import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { claudeAdapter } from '../src/claude/claude-adapter.ts';
import type { AgentProcess } from '../src/claude/spawn-claude.ts';
import type { StubRig } from './stub-agent-rig.ts';
import { stubAgentRig } from './stub-agent-rig.ts';

// A harness the interrupt tests drive line by line (create-session-supervisor-interrupt*.test.ts):
// it reads its writes only when the test says, opening the turn with a captured `init` and
// `requesting`, and ends it with a captured `result`. Every stub speaks Claude's lines, read by
// the Claude adapter; the session's harness is what changes. A `claude` stub echoes each write it
// reads, as Claude does (a slash command excepted), and a stop ends its process. A `pi` stub
// stands for a harness with no echo that aborts in place: a stop before its run streams does
// nothing and the run goes on.

const lines = (name: string): string[] =>
  readFileSync(
    fileURLToPath(new URL(`fixtures/claude/${name}.jsonl`, import.meta.url)),
    'utf8',
  ).split('\n');
const two = lines('session-two-turns');
const queued = lines('queued-mid-turn');
const tasks = lines('stop-hook-tasks');
const find = (from: string[], needle: string): string =>
  from.find((line) => line.includes(needle)) ?? '';

const init = find(two, '"subtype":"init"');
const requesting = find(two, '"status":"requesting"');
const result = find(two, '"type":"result"');
// A reply as Claude streams it: its model call's start, then its deltas and the whole block.
const replyStart = find(tasks, '"type":"message_start"');
const firstDelta = tasks.findIndex((line) => line.includes('"text_delta"'));
const whole = tasks.findIndex((line) => line.includes('"type":"assistant"'));
const reply = tasks.slice(firstDelta, whole + 1);
const otherReply = find(two, '"type":"assistant"');
// No capture has a subagent's own words: that reply again, with only the parent it names swapped.
const subagentReply = otherReply.replace(
  '"parent_tool_use_id":null',
  '"parent_tool_use_id":"toolu_stub"',
);
// Another capture's `init`, naming its own session: a turn the harness starts itself, and a mark
// that the lines before it have been handled once the session id is stored.
const otherInit = find(queued, '"subtype":"init"');
const sessions = {
  first: '86845ede-f4a6-4fc1-a5fb-b6aa1705796b',
  other: '5415f2d9-c6a5-4411-977d-0d6820cc3cb0',
};
// Claude's echo of a write as it reads it (`--replay-user-messages`): the captured echo line with
// only its text swapped for the write's, every other field as Claude wrote it. The text is the one
// thing the supervisor matches, and the capture's own write was plain text just like these.
const captured = find(queued, '"isReplay":true');
const capturedText = 'Use the Bash tool to run `sleep 6`, then reply with the single word first.';
const echoOf = (text: string): string =>
  captured.replace(JSON.stringify(capturedText), JSON.stringify(text));

type Kind = 'claude' | 'pi';

// What the harness echoes of the writes it reads: Claude all but a slash command
// (fixtures/claude/compact-manual), pi nothing.
const echoed = (kind: Kind, read: string[]): string[] =>
  kind === 'claude' ? read.filter((text) => !text.trimStart().startsWith('/')) : [];

interface Stub {
  kind: Kind;
  agent: AgentProcess;
  // Every write the harness read, so its history holds it.
  taken: string[];
  // Every stop sent, and those that landed on an opened turn.
  stops: number;
  stoppedOpen: number;
  // The harness reads what it was sent and opens the turn, unless its process was stopped.
  begin: () => void;
  // The harness ends the turn (its `result`), whether or not it opened.
  finish: () => void;
  // Any line, as the harness writes it.
  say: (line: string) => void;
  // The process leaves on its own (a crash).
  exit: () => void;
}

const stub = (kind: Kind = 'claude'): Stub => {
  const listeners: ((line: string) => void)[] = [];
  const exits: ((code: number | null) => void)[] = [];
  const sent: string[] = [];
  let open = false;
  const say = (line: string): void => {
    for (const listener of listeners) listener(line);
  };
  const leave = (): void => {
    queueMicrotask(() => {
      for (const listener of exits) listener(null);
    });
  };
  const s: Stub = {
    kind,
    taken: [],
    stops: 0,
    stoppedOpen: 0,
    begin: () => {
      if (kind === 'claude' && s.stops > 0) return;
      open = true;
      const read = sent.splice(0);
      s.taken.push(...read);
      say(init);
      say(requesting);
      for (const text of echoed(kind, read)) say(echoOf(text));
    },
    finish: () => {
      open = false;
      say(result);
    },
    say,
    exit: leave,
    agent: {
      send: (text) => void sent.push(text),
      interrupt: () => {
        s.stops += 1;
        if (open) s.stoppedOpen += 1;
        if (open || kind === 'claude') leave();
      },
      onLine: (listener) => void listeners.push(listener),
      onExit: (listener) => void exits.push(listener),
      close: () => Promise.resolve(null),
      kill: () => {},
      stderr: () => '',
    },
  };
  return s;
};

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

// Long enough that a test waiting out the grace by mistake fails on its own timeout, never on
// an assertion it happened to pass in the meantime.
const longGrace = 60_000;

// Each spawn takes the next stub; the session's harness is the first stub's kind.
const rigWith = async (stubs: Stub[], graceMs = longGrace): Promise<StubRig> => {
  let next = 0;
  return stubAgentRig(
    stubs[0]?.kind ?? 'claude',
    (cwd) => claudeAdapter(cwd, { configDir: `${cwd}-claude` }),
    () => {
      const s = stubs[next];
      next += 1;
      if (s === undefined) throw new Error('no stub left to spawn');
      return s.agent;
    },
    graceMs,
  );
};

// Turns ended so far: the supervisor has handled every line up to the latest `result`.
const idles = (rig: StubRig): number =>
  rig.emitted.filter(
    (e: FluxEvent) =>
      fluxEvent.isKnown(e) && e.type === 'session.state' && e.payload.state === 'idle',
  ).length;

// The main agent's replies in the log, oldest first.
const replies = (rig: StubRig): string[] =>
  rig.emitted.flatMap((e: FluxEvent) =>
    fluxEvent.isKnown(e) && e.type === 'msg.assistant' ? [e.payload.text] : [],
  );

// A turn runs to its end: every line it said, a stop's included, has been handled.
const runs = async (rig: StubRig, s: Stub): Promise<void> => {
  const before = idles(rig);
  s.begin();
  s.finish();
  await until(() => idles(rig) === before + 1);
};

// Every line said so far has been handled: a fresh `init` naming the other session is. Claude
// only: to a harness with no echo, an `init` opens the turn and releases a held stop.
const flushed = async (rig: StubRig, s: Stub): Promise<void> => {
  const [line, id] =
    rig.agentSessionId() === sessions.other ? [init, sessions.first] : [otherInit, sessions.other];
  s.say(line);
  await until(() => rig.agentSessionId() === id);
};

export const interruptStub: {
  stub: typeof stub;
  rigWith: typeof rigWith;
  until: typeof until;
  idles: typeof idles;
  runs: typeof runs;
  flushed: typeof flushed;
  echoOf: typeof echoOf;
  replies: typeof replies;
  lines: {
    init: string;
    requesting: string;
    otherInit: string;
    replyStart: string;
    reply: string[];
    otherReply: string;
    subagentReply: string;
  };
  sessions: typeof sessions;
} = {
  stub,
  rigWith,
  until,
  idles,
  runs,
  flushed,
  echoOf,
  replies,
  lines: { init, requesting, otherInit, replyStart, reply, otherReply, subagentReply },
  sessions,
};

import { fluxEvent } from '@flux/protocol';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { stubAgentRig } from '../test/stub-agent-rig.ts';
import { claudeAdapter } from './claude/claude-adapter.ts';
import type { AgentProcess } from './claude/spawn-claude.ts';

// The operator's interrupt between a write and the harness opening its turn (architecture.md §
// Harness traps). Stopped there, a harness that has not read the write yet loses it, while one
// stopped a moment later keeps it in its history: which one the operator got was a race. The
// stub harness reads its writes only when the test says, opening the turn with a captured `init`
// and `requesting`, and ends it with a captured `result`.

const fixture = fileURLToPath(
  new URL('../test/fixtures/claude/session-two-turns.jsonl', import.meta.url),
);
const captured = readFileSync(fixture, 'utf8').split('\n');
const init = captured.find((line) => line.includes('"subtype":"init"')) ?? '';
// What Claude says as a model call starts, which shows a turn it started itself running.
const requesting = captured.find((line) => line.includes('"status":"requesting"')) ?? '';
// Another capture's lines: Claude's echo of a write as it reads it (`--replay-user-messages`), that
// write's text, and an `init` naming that capture's own session.
const other = readFileSync(
  fileURLToPath(new URL('../test/fixtures/claude/queued-mid-turn.jsonl', import.meta.url)),
  'utf8',
).split('\n');
const echo = other.find((line) => line.includes('"isReplay":true')) ?? '';
const echoed = 'Use the Bash tool to run `sleep 6`, then reply with the single word first.';
const otherInit = other.find((line) => line.includes('"subtype":"init"')) ?? '';
const otherSession = '5415f2d9-c6a5-4411-977d-0d6820cc3cb0';
const result = captured.find((line) => line.includes('"type":"result"')) ?? '';

// Long enough that a test waiting out the grace by mistake fails on its own timeout, never on
// an assertion it happened to pass in the meantime.
const longGrace = 60_000;

interface Stub {
  agent: AgentProcess;
  // Every write the harness read, so its history holds it.
  taken: string[];
  // Every stop sent, and those that landed on an opened turn and so ended it.
  stops: number;
  stoppedOpen: number;
  // The harness reads what it was sent and opens the turn, unless its process was stopped.
  begin: () => void;
  // The harness ends the turn (its `result`), whether or not it opened.
  finish: () => void;
  // Any captured line, as the harness writes it.
  say: (line: string) => void;
  // The process leaves on its own (a crash).
  exit: () => void;
}

// `inPlace`: the harness aborts in place, as pi does, so a stop before its run streams does
// nothing and the run goes on; otherwise a stop ends the process, as Claude's does.
const stub = (inPlace = false): Stub => {
  const lines: ((line: string) => void)[] = [];
  const exits: ((code: number | null) => void)[] = [];
  const sent: string[] = [];
  let open = false;
  const leave = (): void => {
    queueMicrotask(() => {
      for (const listener of exits) listener(null);
    });
  };
  const s: Stub = {
    taken: [],
    stops: 0,
    stoppedOpen: 0,
    begin: () => {
      if (!inPlace && s.stops > 0) return;
      open = true;
      s.taken.push(...sent.splice(0));
      for (const listener of lines) {
        listener(init);
        listener(requesting);
      }
    },
    finish: () => {
      open = false;
      for (const listener of lines) listener(result);
    },
    say: (line) => {
      for (const listener of lines) listener(line);
    },
    exit: leave,
    agent: {
      send: (text) => void sent.push(text),
      interrupt: () => {
        s.stops += 1;
        if (open) s.stoppedOpen += 1;
        if (open || !inPlace) leave();
      },
      onLine: (listener) => void lines.push(listener),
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

// Each spawn takes the next stub.
const rigWith = async (stubs: Stub[], graceMs = longGrace) => {
  let next = 0;
  return stubAgentRig(
    'claude',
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

// The turn's first line has been handled once its agent session id is stored.
const opened = async (rig: Awaited<ReturnType<typeof rigWith>>, s: Stub): Promise<void> => {
  s.begin();
  await until(() => rig.agentSessionId() !== null);
};

test('an interrupt before the turn opens waits for it, so the write is in the history', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  expect(s.stops).toBe(0);
  await opened(rig, s);
  expect([s.stops, s.taken.length]).toEqual([1, 1]);
  await until(() => rig.supervisor.state() === 'ended');
});

test('a turn that never opens is stopped once the grace runs out', async () => {
  const s = stub();
  const rig = await rigWith([s], 20);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  await until(() => rig.supervisor.state() === 'ended');
  expect([s.stops, s.taken.length]).toEqual([1, 0]);
});

test('a second interrupt stops at once', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
  await until(() => rig.supervisor.state() === 'ended');
});

test('an interrupt once the turn has opened stops at once', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  await opened(rig, s);
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
  await until(() => rig.supervisor.state() === 'ended');
});

test('a second interrupt that lands before an in-place run streams stops it as it opens', async () => {
  const s = stub(true);
  const rig = await rigWith([s]);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  rig.supervisor.interrupt();
  expect([s.stops, s.stoppedOpen]).toEqual([1, 0]);
  await opened(rig, s);
  expect([s.stops, s.stoppedOpen]).toEqual([2, 1]);
  await until(() => rig.supervisor.state() === 'ended');
});

test('a grace that runs out before an in-place run streams stops it as it opens', async () => {
  const s = stub(true);
  const rig = await rigWith([s], 20);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  await until(() => s.stops === 1);
  expect(s.stoppedOpen).toBe(0);
  await opened(rig, s);
  expect([s.stops, s.stoppedOpen]).toEqual([2, 1]);
  await until(() => rig.supervisor.state() === 'ended');
});

// A held stop belongs to the process it was for: the next agent's turn is not stopped by it.
const respawned = async (first: Stub, hold: (rig: Awaited<ReturnType<typeof rigWith>>) => void) => {
  const second = stub();
  const rig = await rigWith([first, second]);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  hold(rig);
  first.exit();
  await until(() => rig.supervisor.state() === 'ended');
  await rig.supervisor.send('again', [], [], null, [], 'operator');
  expect(rig.spawns).toHaveLength(2);
  await opened(rig, second);
  return second;
};

test('a stop waiting for a turn is dropped when the agent exits first', async () => {
  const second = await respawned(stub(), (rig) => {
    rig.supervisor.interrupt();
  });
  expect(second.stops).toBe(0);
});

test('a stop to repeat on open is dropped when the agent exits first', async () => {
  const second = await respawned(stub(true), (rig) => {
    rig.supervisor.interrupt();
    rig.supervisor.interrupt();
  });
  expect(second.stops).toBe(0);
});

// Turns ended so far: the supervisor has handled every line up to the latest `result`.
const idles = (rig: Awaited<ReturnType<typeof rigWith>>): number =>
  rig.emitted.filter(
    (e) => fluxEvent.isKnown(e) && e.type === 'session.state' && e.payload.state === 'idle',
  ).length;

// The next turn runs to its end; a stop on its open would have counted.
const runs = async (rig: Awaited<ReturnType<typeof rigWith>>, s: Stub): Promise<void> => {
  const before = idles(rig);
  s.begin();
  s.finish();
  await until(() => idles(rig) === before + 1);
};

// A held stop belongs to the turn it was sent to: that turn ending before it opened drops it.
test('a stop waiting for a turn that ends unopened does not stop the next write', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  s.finish();
  await until(() => idles(rig) === 1);
  await rig.supervisor.send('again', [], [], null, [], 'operator');
  await runs(rig, s);
  expect(s.stops).toBe(0);
});

test('an early in-place stop on a turn that ends unopened does not stop the next write', async () => {
  const s = stub(true);
  const rig = await rigWith([s], 20);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  await until(() => s.stops === 1);
  s.finish();
  await until(() => idles(rig) === 1);
  await rig.supervisor.send('again', [], [], null, [], 'operator');
  await runs(rig, s);
  expect(s.stops).toBe(1);
});

// No write between: the turn the harness starts itself (a hook's, say) is not the one stopped,
// since the turn that ended had read the write the stop was for.
test('a stop for a write Claude read is dropped as its turn ends, before a turn the harness starts', async () => {
  const s = stub(true);
  const rig = await rigWith([s]);
  await rig.supervisor.send(echoed, [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  rig.supervisor.interrupt();
  s.say(echo);
  s.finish();
  await until(() => idles(rig) === 1);
  await runs(rig, s);
  expect(s.stops).toBe(1);
});

// A turn Claude started itself is open, the session still idle, when the operator writes and
// interrupts. That turn ends without reading the write: the stop is for the write's turn, next.
test("a stop for a write Claude has not read outlives another turn's end, and stops its own", async () => {
  const s = stub(true);
  const rig = await rigWith([s]);
  await rig.supervisor.send('warm', [], [], null, [], 'operator');
  await runs(rig, s);
  // The self-started turn's first line, handled once its session id is stored.
  s.say(otherInit);
  await until(() => rig.agentSessionId() === otherSession);
  expect(rig.supervisor.state()).toBe('idle');
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  s.finish();
  await until(() => idles(rig) === 2);
  expect(s.stops).toBe(0);
  await runs(rig, s);
  expect(s.stops).toBe(1);
  expect(s.taken).toEqual(['warm', 'go']);
});

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { sequenceHarness } from '../test/sequence-host.ts';
import { createAskRegistry } from './create-ask-registry.ts';
import type { HeldWrite } from './create-held-store.ts';
import { DaemonError } from './daemon-error.ts';
import { createContextSequence } from './create-context-sequence.ts';
import { managerControl } from './manager-control.ts';
import { nudgeTexts } from './nudge-texts.ts';

// How a nudge sequence (ADR 0042 § 20) ends, and what a read shows afterwards, over the real
// tracker and stores with the supervisor's side recorded: every end records the skipped rows of
// the step it was on, an unsendable step or batch ends it cleanly, writes arriving while the batch
// is prepared stay behind it, and a timer from an earlier step does nothing.

afterEach(() => {
  vi.useRealTimers();
});

const ended = { fromSend: true, unconsumed: false, errored: false };
const operator = { kind: 'operator' } as const;
const manager = { kind: 'manager', manager: 's2' } as const;

type Harness = ReturnType<typeof sequenceHarness>;

// A write logged as the supervisor logs a held one, then held.
const holdWrite = async (h: Harness, text: string, sender: HeldWrite['sender'], start = false) => {
  const seq = h.tracker.log.append('s1', {
    type: 'msg.user',
    payload: { text, deferred: true },
  }).seq;
  const kind = nudgeTexts.kindOf(text);
  await h.sequence.hold({ seq, sender, kind, prompt: text, files: [] }, start);
  return seq;
};

const say = (h: Harness, text: string): number =>
  h.tracker.log.append('s1', { type: 'msg.assistant', payload: { text } }).seq;

const started = async (h = sequenceHarness()) => {
  h.read(200_000);
  const seq = await holdWrite(h, 'carry on', operator, true);
  return { h, seq };
};

const compactLines = (h: Harness): void => {
  h.sequence.line({ events: [], compacting: true });
  h.sequence.line({ events: [], compacted: { postTokens: 30_000 } });
  h.tracker.tracker.compacted('s1', 30_000);
};

const unused = (): Promise<never> => Promise.reject(new DaemonError('internal', 'unused'));

// `flux_session_read` of s1 by s2, a manager, through the real handler.
const read = async (h: Harness): Promise<string> => {
  h.tracker.db.prepare("UPDATE sessions SET manager = 1 WHERE session = 's2'").run();
  const result = await managerControl.handle(
    {
      asks: createAskRegistry(),
      log: h.tracker.log,
      sessions: h.tracker.sessions,
      supervisor: () => {
        throw new DaemonError('internal', 'unused');
      },
      emit: () => {},
      openSession: unused,
      archiveSession: unused,
      clearSession: unused,
      getAgents: () => [],
      held: h.host.held,
    },
    { type: 'session.read', session: 's2', target: 's1' },
  );
  return (result as { digest: string }).digest;
};

test('after an interrupt mid-sequence a read shows each write it dropped, but not the nudge', async () => {
  const { h, seq } = await started();
  const mine = await holdWrite(h, 'and this', manager);
  say(h, 'writing notes');
  expect(await h.sequence.exited('interrupt')).toBe(false);
  const digest = await read(h);
  expect(digest).toContain(`dropped unsent: message ${seq} from operator (interrupt)`);
  expect(digest).toContain(`dropped unsent: message ${mine} from manager s2 (interrupt)`);
  expect(digest).toContain('user: and this');
  expect(digest).not.toContain('writing notes');
  expect(digest).not.toContain('Flux: your context');
});

test("a held write and a harness turn ahead of /compact stay readable; the steps' own rows do not", async () => {
  const { h } = await started();
  say(h, 'notes, part one');
  await holdWrite(h, 'mid-notes', manager);
  say(h, 'notes, part two');
  await h.sequence.turnEnded(ended);
  // A turn the harness started runs ahead of the compaction, with a write held in the middle.
  say(h, 'harness reply');
  await holdWrite(h, 'mid-harness', manager);
  h.sequence.line({ events: [], context: { tokens: 200_000, model: 'm' } });
  await h.sequence.turnEnded({ ...ended, fromSend: false });
  compactLines(h);
  say(h, 'compacted');
  await h.sequence.turnEnded(ended);
  const digest = await read(h);
  for (const visible of ['user: mid-notes', 'harness reply', 'user: mid-harness']) {
    expect(digest).toContain(visible);
  }
  const hidden = ['notes, part one', 'notes, part two', 'assistant: compacted', 'user: /compact'];
  for (const line of hidden) {
    expect(digest).not.toContain(line);
  }
});

test('a close during the notes turn still skips the nudge and the notes reply', async () => {
  const { h } = await started();
  say(h, 'notes written');
  expect(await h.sequence.exited('close')).toBe(false);
  const digest = await read(h);
  expect(digest).not.toContain('notes written');
  expect(digest).not.toContain('Flux: your context');
  expect(digest).toContain('user: carry on');
  expect(h.sequence.inSequence()).toBe(false);
});

test('a nudge that cannot be sent ends the sequence and drops what is held', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  h.failNext();
  const seq = await holdWrite(h, 'carry on', operator, true);
  expect(h.delivered).toEqual([]);
  expect(h.emitted.map((e) => e.payload)).toEqual([
    { seq, by: 'operator', reason: 'delivery failed' },
  ]);
  expect(h.host.held.sequence('s1')).toBeNull();
  expect(h.sequence.inSequence()).toBe(false);
  // A self-started sequence whose nudge cannot be sent leaves the session to go idle.
  h.failNext();
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(false);
});

// The compaction landed with a held command and a write behind it; the command is sent.
const commandSent = async () => {
  vi.useFakeTimers();
  const { h } = await started();
  await holdWrite(h, '/code-review', manager);
  await h.sequence.turnEnded(ended);
  compactLines(h);
  await h.sequence.turnEnded(ended);
  expect(h.delivered.at(-1)?.prompt).toBe('/code-review');
  return h;
};

test("a batch that cannot be sent after a command's 30 seconds drops the writes and goes idle", async () => {
  const h = await commandSent();
  h.failNext();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(h.emitted.map((e) => e.payload)).toEqual([
    { seq: 1, by: 'operator', reason: 'delivery failed' },
  ]);
  expect(h.idles).toHaveLength(1);
});

test("while the command's turn runs the batch waits for its end, so the session stays running", async () => {
  const h = await commandSent();
  h.setStarted(true);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(h.delivered.at(-1)?.prompt).toBe('/code-review');
  // The command's turn ends: the batch starts a turn of its own, and its end ends the exchange.
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(h.delivered.at(-1)).toEqual({ prompt: 'carry on', from: 'operator', starts: true });
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.idles).toEqual([]);
});

test('a write arriving while the batch is being sent is held, and goes after the batch', async () => {
  const { h } = await started();
  await h.sequence.turnEnded(ended);
  compactLines(h);
  const ending = h.sequence.turnEnded(ended);
  expect(h.sequence.admit('late', 'operator', false)).toBe('hold');
  const late = await holdWrite(h, 'late', operator);
  expect(await ending).toBe(true);
  expect(h.delivered.at(-1)?.prompt).toBe('carry on');
  expect(h.sequence.holds(late)).toBe(true);
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(h.delivered.at(-1)?.prompt).toBe('late');
  expect(await h.sequence.turnEnded(ended)).toBe(false);
});

test("a step's timer that fired just before the step moved on does nothing", async () => {
  vi.useFakeTimers();
  const { h } = await started(sequenceHarness({ stepMs: 100, commandMs: 30_000 }));
  h.deferSerial();
  await vi.advanceTimersByTimeAsync(100);
  expect(h.queued).toHaveLength(1);
  await h.sequence.turnEnded(ended);
  await Promise.all(h.queued.map((work) => work()));
  expect(h.interrupts).toEqual([]);
});

test('an agent that never started takes no held write: each is dropped, never lost or resent', async () => {
  const { h, seq } = await started();
  await h.sequence.turnEnded(ended);
  compactLines(h);
  // The batch goes to a process that, it turns out, never started.
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(h.delivered.at(-1)?.prompt).toBe('carry on');
  expect(h.sequence.holds(seq)).toBe(true);
  expect(await h.sequence.exited('unstarted')).toBe(false);
  expect(h.emitted.map((e) => e.payload)).toEqual([
    { seq, by: 'operator', reason: 'delivery failed' },
  ]);
  expect(h.sequence.holds(seq)).toBe(false);
  expect(h.host.held.sequence('s1')).toBeNull();
});

test('a nudge sent to an agent that never started: the write never sent stays held and goes next', async () => {
  const { h, seq } = await started();
  expect(await h.sequence.exited('unstarted')).toBe(true);
  expect(h.emitted).toEqual([]);
  expect(h.delivered.at(-1)?.prompt).toBe('carry on');
  expect(h.tracker.tracker.idleNote('s1')?.text).toBe(
    'Compaction failed (the agent could not be started). Context is 200k tokens.',
  );
  expect(h.sequence.holds(seq)).toBe(true);
});

test('a batch taken by the agent is unheld at its first line', async () => {
  const { h, seq } = await started();
  await h.sequence.turnEnded(ended);
  compactLines(h);
  await h.sequence.turnEnded(ended);
  // A line that is not the turn's own (a rate-limit notice) shows nothing taken.
  h.sequence.line({ events: [{ type: 'rate_limit', payload: { windows: [] } }] });
  expect(h.sequence.holds(seq)).toBe(true);
  h.sequence.line({ events: [], turnStart: true });
  expect(h.sequence.holds(seq)).toBe(false);
  // A crash after that carries no held write to drop.
  expect(await h.sequence.exited('other')).toBe(false);
  expect(h.emitted).toEqual([]);
});

test('a turn the harness started while the notes file was prepared runs first; the nudge goes at its end', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  h.setStarted(true);
  await holdWrite(h, 'carry on', operator, true);
  expect(h.delivered).toEqual([]);
  // In that turn only the ask is refused, as in any harness-started turn in the sequence.
  expect(h.sequence.refusal('notify')).toBeNull();
  expect(h.sequence.refusal('ask')).toBe(nudgeTexts.notNowAsk);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  expect(h.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
  expect(h.sequence.refusal('notify')).toBe(nudgeTexts.notNow);
  await h.sequence.turnEnded(ended);
  expect(h.delivered.at(-1)?.prompt).toBe(`/compact ${nudgeTexts.staleFocus}`);
});

test('a turn that ends while the notes file is prepared does not advance the sequence', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  const holding = holdWrite(h, 'carry on', operator, true);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  await holding;
  expect(h.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
});

test('a close keeps nothing already sent held: no resend after a restart, and no drop', async () => {
  const { h, seq } = await started();
  await h.sequence.turnEnded(ended);
  compactLines(h);
  await h.sequence.turnEnded(ended);
  expect(h.sequence.holds(seq)).toBe(true);
  expect(await h.sequence.exited('close')).toBe(false);
  expect(h.sequence.holds(seq)).toBe(false);
  expect(h.emitted).toEqual([]);
  const sent = h.delivered.length;
  await createContextSequence(h.host).resume();
  expect(h.delivered).toHaveLength(sent);
});

test("a harness turn's flux_compact before the nudge records its focus without locking it", async () => {
  const h = sequenceHarness();
  h.read(200_000);
  h.setStarted(true);
  await holdWrite(h, 'carry on', operator, true);
  expect(h.sequence.compact('from the harness turn')).toBe(true);
  await h.sequence.turnEnded({ ...ended, fromSend: false });
  // The notes turn writes its notes, and its own call is the one that counts.
  await mkdir(join(h.host.worktree, '.flux'), { recursive: true });
  await writeFile(join(h.host.worktree, '.flux', 'state.md'), 'notes');
  expect(h.sequence.compact('read .flux/state.md first')).toBe(true);
  expect(h.sequence.compact('a second call')).toBe(true);
  await h.sequence.turnEnded(ended);
  expect(h.delivered.at(-1)?.prompt).toBe('/compact read .flux/state.md first');
});

test('the wait for a harness turn before the nudge is bounded by the step limit', async () => {
  vi.useFakeTimers();
  const h = sequenceHarness({ stepMs: 100, commandMs: 30_000 });
  h.read(200_000);
  h.setStarted(true);
  await holdWrite(h, 'carry on', operator, true);
  expect(h.delivered).toEqual([]);
  await vi.advanceTimersByTimeAsync(100);
  expect(h.interrupts).toHaveLength(1);
  // The interrupted agent's exit sends the nudge to the next process.
  expect(await h.sequence.exited('other')).toBe(true);
  expect(h.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
});

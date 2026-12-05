import { expect, test, vi } from 'vitest';

import { sequenceHarness } from '../test/sequence-host.ts';
import { createContextSequence } from './create-context-sequence.ts';
import type { HeldWrite } from './create-held-store.ts';
import { nudgeTexts } from './nudge-texts.ts';

// A manager's `/compact` as the sequence runs it (ADR 0042 § 20), over the real tracker and stores
// with the supervisor's side recorded: what is held behind it goes after it in order, an operator
// interrupt drops what it held, a self-update delivers it, and a send that fails says so.

type Harness = ReturnType<typeof sequenceHarness>;

const ended = { fromSend: true, unconsumed: false, errored: false };
const operator = { kind: 'operator' } as const;

// The manager's `/compact` row, logged as the send logs it, then run.
const compact = async (h: Harness): Promise<boolean> => {
  const seq = h.host.logUser('/compact').seq;
  return h.sequence.managerCompact({ text: '/compact', seq, manager: 'm1' });
};

// A write logged as the supervisor logs a held one, then held.
const holdWrite = async (h: Harness, text: string, sender: HeldWrite['sender']) => {
  const seq = h.tracker.log.append('s1', {
    type: 'msg.user',
    payload: { text, deferred: true },
  }).seq;
  await h.sequence.hold(
    { seq, sender, kind: nudgeTexts.kindOf(text), prompt: text, files: [] },
    false,
  );
  return seq;
};

const prompts = (h: Harness): string[] => h.delivered.map((d) => d.prompt);

test('a held slash command goes alone after it, then the held write', async () => {
  const h = sequenceHarness();
  await compact(h);
  await holdWrite(h, 'carry on', operator);
  await holdWrite(h, '/model opus', { kind: 'manager', manager: 'm1' });
  h.sequence.line({ events: [], compacted: { postTokens: 30_000 } });
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(prompts(h)).toEqual(['/compact', '/model opus']);
  h.sequence.line({ events: [], turnStart: true });
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(prompts(h)).toEqual(['/compact', '/model opus', 'carry on']);
  expect(h.delivered.map((d) => d.from)).toEqual(['other', { manager: 'm1' }, 'operator']);
});

test('an operator interrupt drops what it held and skips the next nudge only then', async () => {
  const quiet = sequenceHarness();
  await compact(quiet);
  expect(await quiet.sequence.exited('interrupt')).toBe(false);
  expect(quiet.host.held.skipNudge('s1')).toBe(false);
  const h = sequenceHarness();
  await compact(h);
  const seq = await holdWrite(h, 'carry on', operator);
  expect(await h.sequence.exited('interrupt')).toBe(false);
  expect(h.host.held.skipNudge('s1')).toBe(true);
  expect(h.emitted.map((e) => e.payload)).toContainEqual(
    expect.objectContaining({ seq, reason: 'interrupt' }),
  );
});

test('after a self-update the write held behind it is delivered, with no nudge', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  await compact(h);
  await holdWrite(h, 'carry on', operator);
  await createContextSequence(h.host).resume();
  expect(prompts(h)).toEqual(['/compact', 'carry on']);
});

test('a send that fails reports nothing sent', async () => {
  const h = sequenceHarness();
  h.failNext();
  expect(await compact(h)).toBe(false);
  expect(h.sequence.active()).toBe(false);
});

// While a turn the harness started runs, the `/compact` waits for it.
const waiting = async (limits?: { stepMs: number; commandMs: number }) => {
  const h = sequenceHarness(limits);
  h.setStarted(true);
  await compact(h);
  expect(h.delivered).toEqual([]);
  return h;
};

const drops = (h: Harness): unknown[] =>
  h.emitted.filter((e) => e.type === 'write.dropped').map((e) => e.payload);

test('a wait past its limit interrupts the turn, and the /compact goes to the next process', async () => {
  const h = await waiting({ stepMs: 5, commandMs: 30_000 });
  await vi.waitFor(() => {
    expect(h.interrupts).toHaveLength(1);
  });
  expect(await h.sequence.exited('other')).toBe(true);
  expect(prompts(h)).toEqual(['/compact']);
  expect(drops(h)).toEqual([]);
});

const dropped = (reason: string) => [{ seq: 1, by: 'manager', manager: 'm1', reason }];

test('an interrupt or a close during the wait logs the /compact as never sent', async () => {
  const interrupted = await waiting();
  expect(await interrupted.sequence.exited('interrupt')).toBe(false);
  const closed = await waiting();
  expect(await closed.sequence.exited('close')).toBe(false);
  expect(drops(interrupted)).toEqual(dropped('interrupt'));
  expect(drops(closed)).toEqual(dropped('closed'));
  expect([...prompts(interrupted), ...prompts(closed)]).toEqual([]);
});

test('a send that fails after the wait logs the /compact as never sent', async () => {
  const h = await waiting();
  h.failNext();
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(drops(h)).toEqual(dropped('delivery failed'));
});

// A manager's read names the step by its own row and its manager (ADR 0046), even when a turn the
// harness started logged rows after it, so the step's range starts past them. While that turn runs
// first, the step is named as queued behind it (#231).
test("the step it is on is the manager's /compact row, after a harness turn's rows too", async () => {
  const direct = sequenceHarness();
  await compact(direct);
  expect(direct.sequence.step()).toEqual({ kind: 'compaction', seq: 1, manager: 'm1' });
  const h = await waiting();
  expect(h.sequence.step()).toEqual({ kind: 'compaction', seq: 1, manager: 'm1', queued: true });
  h.tracker.log.append('s1', { type: 'msg.assistant', payload: { text: 'harness reply' } });
  h.setStarted(false);
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(h.sequence.step()).toEqual({ kind: 'compaction', seq: 1, manager: 'm1' });
});

// A `/compact` sent just as the harness started a turn: queued behind it while that turn reads the
// model, still queued past its end (`waitOn`), and the step once the compaction's own lines show.
test('a /compact sent behind a harness turn is queued until its compaction shows', async () => {
  const h = sequenceHarness();
  await compact(h);
  const queued = { kind: 'compaction', seq: 1, manager: 'm1', queued: true };
  h.sequence.line({ events: [], context: { tokens: 200_000, model: 'm' } });
  expect(h.sequence.step()).toEqual(queued);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  expect(h.sequence.step()).toEqual(queued);
  h.sequence.line({ events: [], compacting: true });
  expect(h.sequence.step()).toEqual({ kind: 'compaction', seq: 1, manager: 'm1' });
});

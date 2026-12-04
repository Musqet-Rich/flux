import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { sequenceHarness } from '../test/sequence-host.ts';
import type { HeldWrite } from './create-held-store.ts';
import { createContextSequence } from './create-context-sequence.ts';
import { nudgeTexts } from './nudge-texts.ts';

// The nudge sequence (ADR 0042 § 20) step by step, over the real tracker and stores, with the
// supervisor's side recorded. The supervisor's own wiring runs end to end against real captures in
// create-session-supervisor-nudge.test.ts; these walk the paths a capture cannot easily reach.

afterEach(() => {
  vi.useRealTimers();
});

const ended = { fromSend: true, unconsumed: false, errored: false };

const write = (seq: number, prompt: string, sender: HeldWrite['sender']): HeldWrite => ({
  seq,
  sender,
  kind: nudgeTexts.kindOf(prompt),
  prompt,
  files: [],
});

const operator = { kind: 'operator' } as const;
const manager = { kind: 'manager', manager: 'm1' } as const;

// A session read at 200k (amber), its operator write held and the nudge sent.
const started = async (h = sequenceHarness()) => {
  h.read(200_000);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
  await h.sequence.hold(write(1, 'carry on', operator), true);
  return h;
};

// The `/compact` turn: its compaction lines, a successful boundary, its end.
const compactTurn = async (h: Awaited<ReturnType<typeof started>>) => {
  h.sequence.line({ events: [], compacting: true });
  h.sequence.line({ events: [], compacted: { postTokens: 30_000 } });
  h.tracker.tracker.compacted('s1', 30_000);
  return h.sequence.turnEnded(ended);
};

test('a held command goes alone before the batch, which is the writes in order, operator last', async () => {
  const h = await started();
  expect(h.delivered[0]).toEqual({
    prompt: nudgeTexts.nudge(200_000),
    from: 'other',
    starts: true,
  });
  expect(h.sequence.inSequence()).toBe(true);
  expect(h.sequence.admit('/model opus', { manager: 'm1' }, false)).toBe('hold');
  await h.sequence.hold(write(3, '/model opus', manager), false);
  await h.sequence.hold(write(4, 'and this', manager), false);
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(h.delivered[1]?.prompt).toBe(`/compact ${nudgeTexts.staleFocus}`);
  expect(await compactTurn(h)).toBe(true);
  expect(h.sequence.inSequence()).toBe(false);
  expect(h.delivered[2]).toEqual({ prompt: '/model opus', from: { manager: 'm1' }, starts: true });
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(h.delivered[3]).toEqual({
    prompt: 'and this\n\ncarry on',
    from: 'operator',
    starts: true,
  });
  // The batch's own turn ends the exchange: one idle, and nothing is left held.
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.host.held.sequence('s1')).toBeNull();
  expect(h.host.held.held('s1')).toEqual([]);
  expect(h.tracker.sessions.context('s1')).toMatchObject({ nudged: 'high', held: 200_000 });
});

test('the refusals follow the step: all in the notes turn, the ask until the batch, none after', async () => {
  const h = await started();
  for (const tool of ['ask', 'notify', 'offer', 'manager'] as const) {
    expect(h.sequence.refusal(tool)).toBe(nudgeTexts.notNow);
  }
  await h.sequence.turnEnded(ended);
  expect(h.sequence.refusal('ask')).toBe(nudgeTexts.notNowAsk);
  expect(h.sequence.refusal('notify')).toBeNull();
  await compactTurn(h);
  expect(h.sequence.refusal('ask')).toBeNull();
});

test('flux_compact in the sequence only records its focus, once, used if the notes were written', async () => {
  const h = await started();
  expect(h.sequence.compact('read .flux/state.md first, then the plan')).toBe(true);
  expect(h.sequence.compact('a second one')).toBe(true);
  await mkdir(join(h.host.worktree, '.flux'));
  await writeFile(join(h.host.worktree, '.flux', 'state.md'), 'next: the tests\n');
  await h.sequence.turnEnded(ended);
  expect(h.delivered[1]?.prompt).toBe('/compact read .flux/state.md first, then the plan');
  // After the compaction step a flux_compact is not the sequence's to record.
  await compactTurn(h);
  expect(h.sequence.compact()).toBe(false);
});

test('a turn with a model call and no compaction lines ran ahead of the compaction: it waits', async () => {
  const h = await started();
  await h.sequence.turnEnded(ended);
  h.sequence.line({ events: [], context: { tokens: 210_000, model: 'claude-opus-5' } });
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  expect(h.delivered).toHaveLength(2);
  expect(await compactTurn(h)).toBe(true);
  expect(h.delivered[2]?.prompt).toBe('carry on');
});

test('steps past their limit are interrupted; the compaction still goes, then counts as failed', async () => {
  vi.useFakeTimers();
  const h = await started();
  vi.advanceTimersByTime(600_000);
  expect(h.interrupts).toHaveLength(1);
  // The notes turn's process went: the compaction goes to the next one.
  expect(await h.sequence.exited('other')).toBe(true);
  expect(h.delivered[1]?.prompt).toBe(`/compact ${nudgeTexts.staleFocus}`);
  vi.advanceTimersByTime(600_000);
  expect(h.interrupts).toHaveLength(2);
  expect(await h.sequence.exited('other')).toBe(true);
  expect(h.delivered[2]?.prompt).toBe('carry on');
  // The operator's write was held, so the failure rides the exchange's idle push.
  expect(h.tracker.pushes).toEqual([]);
  expect(h.tracker.tracker.idleNote('s1')).toEqual({
    text: "Compaction failed (the daemon's 10-minute limit). Context is 200k tokens.",
    force: true,
  });
});

test("a crash nobody caused fails the compaction, pushes, and the manager's write still goes", async () => {
  const h = sequenceHarness();
  h.read(200_000);
  await h.sequence.hold(write(1, 'carry on', manager), true);
  expect(await h.sequence.exited('other')).toBe(true);
  expect(h.delivered[1]).toEqual({ prompt: 'carry on', from: { manager: 'm1' }, starts: true });
  expect(h.tracker.pushes.map((p) => p.summary)).toEqual([
    'Compaction failed (the agent crashed). Context is 200k tokens.',
  ]);
  expect(h.tracker.sessions.context('s1')).toMatchObject({ baseline: 200_000, pushed: 'high' });
});

test('an errored compaction writes nothing and pushes nothing, and the writes still go', async () => {
  const h = await started();
  await h.sequence.turnEnded(ended);
  expect(await h.sequence.turnEnded({ ...ended, errored: true })).toBe(true);
  expect(h.delivered[2]?.prompt).toBe('carry on');
  expect(h.tracker.sessions.context('s1')).toMatchObject({ nudged: 'ok', baseline: null });
  expect(h.tracker.pushes).toEqual([]);
});

test('a close leaves the held writes; after a self-update they go, or the sequence runs again', async () => {
  const h = await started();
  await h.sequence.turnEnded(ended);
  h.sequence.line({ events: [], compacted: { postTokens: 30_000 } });
  expect(await h.sequence.exited('close')).toBe(false);
  expect(h.host.held.sequence('s1')).toEqual({ phase: 'compact', landed: true });
  await createContextSequence(h.host).resume();
  expect(h.delivered.at(-1)?.prompt).toBe('carry on');
  // A compaction that had not landed runs again from the nudge, holding the write throughout.
  const again = await started();
  expect(await again.sequence.exited('close')).toBe(false);
  await createContextSequence(again.host).resume();
  expect(again.delivered.map((d) => d.prompt)).toEqual([
    nudgeTexts.nudge(200_000),
    nudgeTexts.nudge(200_000),
  ]);
  expect(again.host.held.held('s1').map((w) => w.seq)).toEqual([1]);
});

test('a session that cannot write a file skips the notes turn and compacts at once', async () => {
  const h = await started(sequenceHarness(undefined, { mode: 'none' }));
  expect(h.delivered.map((d) => d.prompt)).toEqual([`/compact ${nudgeTexts.staleFocus}`]);
  expect(h.sequence.refusal('notify')).toBeNull();
});

test('what starts a sequence: a turn-starting write over the line, once per level', () => {
  const h = sequenceHarness();
  expect(h.sequence.admit('hi', 'operator', true)).toBe('pass');
  h.read(200_000);
  expect(h.sequence.admit('/model opus', 'operator', true)).toBe('pass');
  expect(h.sequence.admit('hi', 'operator', false)).toBe('pass');
  expect(h.sequence.admit('/code-review', { manager: 'm1' }, true)).toBe('start');
  // The operator's skip, after they interrupted a sequence, is spent by their next send only.
  h.host.held.setSkipNudge('s1', true);
  expect(h.sequence.admit('hi', { manager: 'm1' }, true)).toBe('start');
  expect(h.sequence.admit('hi', 'operator', true)).toBe('pass');
  expect(h.host.held.skipNudge('s1')).toBe(false);
  h.tracker.db.prepare("UPDATE sessions SET agent = 'pi' WHERE session = 's1'").run();
  expect(h.sequence.admit('hi', 'operator', true)).toBe('pass');
});

test("a turn the session started itself is checked as it ends; a write's turn is not", async () => {
  const h = sequenceHarness();
  h.read(200_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false, unconsumed: true })).toBe(false);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  expect(h.delivered.map((d) => d.prompt)).toEqual([nudgeTexts.nudge(200_000)]);
  await h.sequence.turnEnded(ended);
  // Nothing was held, so the session is sent a resume turn, whose end is the exchange's end (#135).
  expect(await compactTurn(h)).toBe(true);
  expect(h.delivered.at(-1)).toEqual({ prompt: nudgeTexts.resume, from: 'other', starts: true });
  expect(h.sequence.admit('hi', 'operator', true)).toBe('pass');
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.tracker.sessions.context('s1').nudged).toBe('high');
});

test('a self-started sequence with a write held during it sends the write, not a resume', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(true);
  await h.sequence.hold(write(5, 'next step', manager), false);
  await h.sequence.turnEnded(ended);
  expect(await compactTurn(h)).toBe(true);
  expect(h.delivered.map((d) => d.prompt)).not.toContain(nudgeTexts.resume);
  expect(h.delivered.at(-1)?.prompt).toContain('next step');
});

test('a self-started sequence whose compaction fails sends no resume', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  await h.sequence.turnEnded({ ...ended, fromSend: false });
  await h.sequence.turnEnded(ended);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.delivered.map((d) => d.prompt)).not.toContain(nudgeTexts.resume);
});

test('a held command with no writes behind it ends the exchange if it starts no turn', async () => {
  vi.useFakeTimers();
  const h = sequenceHarness();
  h.read(200_000);
  await h.sequence.hold(write(1, '/code-review', operator), true);
  await h.sequence.turnEnded(ended);
  await compactTurn(h);
  expect(h.delivered.at(-1)?.prompt).toBe('/code-review');
  await vi.advanceTimersByTimeAsync(30_000);
  expect(h.idles).toHaveLength(1);
  expect(h.host.held.sequence('s1')).toBeNull();
});

test('an interrupt drops what is held and skips the next nudge', async () => {
  const h = await started();
  expect(await h.sequence.exited('interrupt')).toBe(false);
  expect(h.emitted.map((e) => e.payload)).toEqual([
    { seq: 1, by: 'operator', reason: 'interrupt' },
  ]);
  expect(h.host.held.skipNudge('s1')).toBe(true);
  expect(h.host.held.skips('s1')).toHaveLength(1);
  expect(h.sequence.holds(1)).toBe(false);
});

test('held writes that cannot be sent are dropped, each sender told, the operator offered a draft', async () => {
  const h = await started();
  await h.sequence.hold(write(3, 'and this', manager), false);
  await h.sequence.turnEnded(ended);
  h.failNext();
  expect(await compactTurn(h)).toBe(false);
  expect(h.emitted.map((e) => e.payload)).toEqual([
    { seq: 1, by: 'operator', reason: 'delivery failed' },
    { seq: 3, by: 'manager', manager: 'm1', reason: 'delivery failed' },
  ]);
  expect(h.host.held.held('s1')).toEqual([]);
  expect(h.host.held.sequence('s1')).toBeNull();
  expect(h.sequence.refusal('ask')).toBeNull();
});

test('a close while the notes file is prepared: no sequence row, nothing sent', async () => {
  const h = sequenceHarness();
  h.read(200_000);
  const holding = h.sequence.hold(write(1, 'carry on', operator), true);
  h.close();
  await holding;
  expect(h.delivered).toEqual([]);
  expect(h.host.held.sequence('s1')).toBeNull();
  expect(h.sequence.inSequence()).toBe(false);
});

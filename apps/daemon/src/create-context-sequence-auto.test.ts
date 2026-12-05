import { expect, test } from 'vitest';

import { autoHarness } from '../test/auto-compact-harness.ts';

// A `chain` manager's auto-compact (ADR 0042 § 12) as the nudge sequence runs it, over the real
// tracker and stores: never a nudge, the `/compact` alone once a turn ends above the trigger, the
// trigger following each compaction, and the red push only once the compaction has run.

const { compact, ended, lands, manager, prompts } = autoHarness;
const auto = autoHarness.row;

test('a manager turn ending above 100k sends the /compact alone, and its size sets the trigger', async () => {
  const h = manager();
  h.read(120_000);
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(prompts(h)).toEqual([compact]);
  expect(await lands(h, 40_000, 95_000)).toBe(false);
  expect(auto(h)).toMatchObject({ due: 0, post_tokens: 95_000, trigger_tokens: 145_000 });
  h.read(140_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(prompts(h)).toEqual([compact]);
});

test('a manager over a threshold is never nudged, and a write below the trigger passes', async () => {
  const h = manager();
  h.read(90_000);
  expect(await h.sequence.turnEnded({ ...ended, fromSend: false })).toBe(false);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('pass');
  h.tracker.settings.set({ contextHighTokens: 60_000, contextRedTokens: 120_000 });
  h.tracker.tracker.relevelAll();
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('pass');
});

test('a self turn never makes it due', async () => {
  const h = manager();
  h.read(120_000);
  expect(await h.sequence.turnEnded({ ...ended, self: true })).toBe(false);
  expect(auto(h)).toBeUndefined();
});

test('due with a write behind the turn, it runs before the next turn-starting write', async () => {
  const h = manager();
  h.read(120_000);
  expect(await h.sequence.turnEnded({ ...ended, unconsumed: true })).toBe(false);
  expect(h.sequence.admit('/model opus', 'operator', true)).toBe('pass');
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
  await autoHarness.hold(h, 'carry on', true);
  expect(prompts(h)).toEqual([compact]);
  expect(await lands(h, 40_000, 95_000)).toBe(true);
  expect(prompts(h)).toEqual([compact, 'carry on']);
});

test('red is not pushed while the compaction is due, only when still red after it', async () => {
  const h = manager();
  h.read(320_000);
  expect(h.tracker.pushes).toEqual([]);
  await h.sequence.turnEnded(ended);
  await lands(h, 250_000, 310_000);
  expect(h.tracker.pushes.map((p) => p.summary)).toEqual([
    'Still red after compacting: context is 310k tokens.',
  ]);
});

test('a compaction landing near the cap switches it off, so the next red crossing pushes', async () => {
  const h = manager();
  h.read(200_000);
  await h.sequence.turnEnded(ended);
  await lands(h, 200_000, 265_000);
  h.read(330_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.tracker.pushes).toHaveLength(1);
});

test('three errored attempts count as a failure: told at red, retried only after growth', async () => {
  const h = manager();
  h.read(320_000);
  const errored = { ...ended, errored: true };
  await h.sequence.turnEnded(ended);
  expect(await h.sequence.turnEnded(errored)).toBe(false);
  // Retried at the next paced delivery (§ 12), never straight after the next turn.
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(prompts(h)).toEqual([compact]);
  await autoHarness.hold(h, 'wake one', true);
  await h.sequence.turnEnded(errored);
  // The held write goes after the errored attempt; its turn's end does not retry either.
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.tracker.pushes).toEqual([]);
  await autoHarness.hold(h, 'wake two', true);
  await h.sequence.turnEnded(errored);
  expect(prompts(h)).toEqual([compact, compact, 'wake one', compact, 'wake two']);
  expect(auto(h)).toMatchObject({ due: 0, uncapped: 1, trigger_tokens: 370_000 });
  await h.sequence.turnEnded(ended);
  expect(h.tracker.tracker.idleNote('s1')).toMatchObject({
    text: expect.stringContaining('three errored attempts in a row'),
  });
  expect(await h.sequence.turnEnded(ended)).toBe(false);
});

test('an interrupt leaves it due and skips it once only when it dropped a write', async () => {
  const h = manager();
  h.read(120_000);
  await h.sequence.turnEnded(ended);
  expect(await h.sequence.exited('interrupt')).toBe(false);
  expect(h.host.held.skipNudge('s1')).toBe(false);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
});

test('a clear resets the trigger to 100k', async () => {
  const h = manager();
  h.read(200_000);
  await h.sequence.turnEnded(ended);
  await lands(h, 100_000, 160_000);
  h.tracker.tracker.cleared('s1');
  expect(auto(h)).toBeUndefined();
});

test('a manager on a harness with no /compact is pushed at red as any session', async () => {
  const h = manager('pi');
  h.read(320_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(h.tracker.pushes).toHaveLength(1);
});

test('a manager whose breaker is tripped is not sent its compaction; it waits for the next write', async () => {
  const h = manager();
  h.tracker.db.prepare("UPDATE sessions SET breaker = '2026-12-05T10:00:00.000Z'").run();
  h.read(120_000);
  expect(await h.sequence.turnEnded(ended)).toBe(false);
  expect(prompts(h)).toEqual([]);
  expect(auto(h)).toMatchObject({ due: 1 });
});

import { expect, test } from 'vitest';

import type { SequenceHarness } from '../test/sequence-host.ts';
import { sequenceHarness } from '../test/sequence-host.ts';
import { nudgeTexts } from './nudge-texts.ts';

// A `chain` manager's auto-compact (ADR 0042 § 12) as the nudge sequence runs it, over the real
// tracker and stores: never a nudge, the `/compact` alone once a turn ends above the trigger, the
// trigger following each compaction, and the red push only once the compaction has run.

const ended = { fromSend: true, unconsumed: false, errored: false };
const compact = `/compact ${nudgeTexts.managerFocus}`;

const manager = (harness = 'claude'): SequenceHarness => {
  const h = sequenceHarness();
  h.tracker.db
    .prepare('UPDATE sessions SET chain = 1, agent = ? WHERE session = ?')
    .run(harness, 's1');
  return h;
};

const prompts = (h: SequenceHarness): string[] => h.delivered.map((d) => d.prompt);
const auto = (h: SequenceHarness) => h.tracker.db.prepare('SELECT * FROM auto_compact').get();

// The compaction's turn ends with a boundary at `post`, then the first reading after it.
const lands = async (h: SequenceHarness, post: number, reading: number): Promise<boolean> => {
  h.sequence.line({ events: [], compacted: { postTokens: post } });
  h.tracker.tracker.compacted('s1', post);
  const keep = await h.sequence.turnEnded(ended);
  h.read(reading);
  return keep;
};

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
  const seq = h.host.logUser('carry on').seq;
  const held = { seq, sender: { kind: 'operator' as const }, kind: 'write' as const };
  await h.sequence.hold({ ...held, prompt: 'carry on', files: [] }, true);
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
  await h.sequence.turnEnded(ended);
  await h.sequence.turnEnded(errored);
  expect(h.tracker.pushes).toEqual([]);
  await h.sequence.turnEnded(ended);
  await h.sequence.turnEnded(errored);
  expect(prompts(h)).toEqual([compact, compact, compact]);
  // Nothing was held, so the failure rides on the manager's idle push, forced.
  expect(h.tracker.tracker.idleNote('s1')).toMatchObject({
    text: expect.stringContaining('three errored attempts in a row'),
    force: true,
  });
  expect(auto(h)).toMatchObject({ due: 0, uncapped: 1, trigger_tokens: 370_000 });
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

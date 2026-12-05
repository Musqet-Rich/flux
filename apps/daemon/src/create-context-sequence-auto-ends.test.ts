import { expect, test } from 'vitest';

import { autoHarness } from '../test/auto-compact-harness.ts';
import { createContextSequence } from './create-context-sequence.ts';

// How a `chain` manager's auto-compact (ADR 0042 § 12) meets the rest of the sequence: a manager's
// own `/compact` to it, the turn after the held writes, an interrupt, a crash and a self-update.

const { compact, ended, hold, lands, manager, prompts, row } = autoHarness;
const errored = { ...ended, errored: true };

const managerCompact = async (h: ReturnType<typeof manager>): Promise<void> => {
  const seq = h.host.logUser('/compact').seq;
  await h.sequence.managerCompact({ text: '/compact', seq, manager: 'm1' });
};

test("a manager's /compact that errors three times leaves the trigger alone", async () => {
  const h = manager();
  h.read(90_000);
  await managerCompact(h);
  await h.sequence.turnEnded(errored);
  await managerCompact(h);
  await h.sequence.turnEnded(errored);
  await managerCompact(h);
  await h.sequence.turnEnded(errored);
  expect(row(h)).toBeUndefined();
});

test("a manager's /compact moves the trigger: from its size, or past a failure", async () => {
  const landed = manager();
  landed.read(90_000);
  await managerCompact(landed);
  await lands(landed, 40_000, 110_000);
  expect(row(landed)).toMatchObject({ post_tokens: 110_000, trigger_tokens: 160_000 });
  const failed = manager();
  failed.read(90_000);
  await managerCompact(failed);
  await failed.sequence.turnEnded(ended);
  expect(row(failed)).toMatchObject({ uncapped: 1, trigger_tokens: 140_000 });
});

test('the turn after the held writes is checked against the trigger too', async () => {
  const h = manager();
  h.read(120_000);
  await h.sequence.turnEnded(ended);
  await hold(h, 'carry on', false);
  await lands(h, 40_000, 95_000);
  h.read(160_000);
  expect(await h.sequence.turnEnded(ended)).toBe(true);
  expect(prompts(h)).toEqual([compact, 'carry on', compact]);
});

test('an interrupt that dropped a write skips the due compaction once, and it stays due', async () => {
  const h = manager();
  h.read(120_000);
  await h.sequence.turnEnded(ended);
  await hold(h, 'carry on', false);
  expect(await h.sequence.exited('interrupt')).toBe(false);
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('pass');
  expect(h.sequence.admit('carry on', 'operator', true)).toBe('start');
});

test('a crash during it is a failure: the trigger moves and the idle push says so', async () => {
  const h = manager();
  h.read(320_000);
  await h.sequence.turnEnded(ended);
  expect(await h.sequence.exited('other')).toBe(false);
  expect(row(h)).toMatchObject({ due: 0, uncapped: 1, trigger_tokens: 370_000 });
  expect(h.tracker.tracker.idleNote('s1')?.text).toContain('the agent crashed');
});

test('after a self-update it runs again while due, and delivers directly once not', async () => {
  const due = manager();
  due.read(120_000);
  await due.sequence.turnEnded(ended);
  await hold(due, 'carry on', false);
  await createContextSequence(due.host).resume();
  expect(prompts(due)).toEqual([compact, compact]);
  const undue = manager();
  undue.read(120_000);
  await undue.sequence.turnEnded(ended);
  await hold(undue, 'carry on', false);
  undue.tracker.db.prepare('UPDATE auto_compact SET due = 0').run();
  await createContextSequence(undue.host).resume();
  expect(prompts(undue)).toEqual([compact, 'carry on']);
});

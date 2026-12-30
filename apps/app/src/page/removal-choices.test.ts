import { expect, test } from 'vitest';

import { four, member, people } from '../../test/hand-network.ts';
import { removalChoices } from './removal-choices.ts';

const { workshop, harbour, phone, tablet } = people;
const from = {
  members: four,
  member: harbour,
  self: phone,
  inReach: workshop,
  since: undefined,
  chosen: new Map<string, boolean>(),
};
const ticked = (more: Partial<Omit<typeof from, 'since'>> & { since?: number }): string[] =>
  removalChoices.list({ ...from, ...more }).flatMap((one) => (one.isTicked ? [one.member.id] : []));

test('everybody else is listed, the newest first', () => {
  expect(removalChoices.list(from).map((one) => one.member.id)).toEqual([tablet, phone, workshop]);
});

test('only who was first heard of since the loss is ticked, never this app nor the box in reach', () => {
  expect(ticked({})).toEqual([]);
  expect(ticked({ since: 4001 })).toEqual([]);
  expect(ticked({ since: 4000 })).toEqual([tablet]);
  const all = four.map((one) => ({ ...one, heard: 9000 }));
  expect(ticked({ members: all, since: 1 })).toEqual([tablet]);
  // What the operator says comes first, but not for those two.
  const chosen = new Map([tablet, phone, workshop].map((id) => [id, id !== tablet]));
  expect(ticked({ members: all, since: 1, chosen })).toEqual([]);
});

test('a time that only its record claims ticks nobody', () => {
  const members = [...four, member('later'.padEnd(22, '-'), { time: 9_000_000 })];
  expect(ticked({ members, since: 5000 })).toEqual([]);
});

test('who is not ticked is to be kept', () => {
  const choices = removalChoices.list({ ...from, chosen: new Map([[tablet, true]]) });
  expect(removalChoices.removal(harbour, choices)).toEqual({
    members: [harbour, tablet],
    keep: [phone, workshop],
  });
});

test('one full box has to stay', () => {
  expect(removalChoices.isLastFull(four, harbour)).toBe(false);
  const one = four.filter(({ id }) => id !== harbour);
  expect(removalChoices.isLastFull(one, workshop)).toBe(true);
  expect(removalChoices.isLastFull(one, tablet)).toBe(false);
  expect(removalChoices.leavesNone(four, { members: [workshop, harbour], keep: [] })).toBe(true);
  expect(removalChoices.leavesNone(four, { members: [harbour, tablet], keep: [] })).toBe(false);
});

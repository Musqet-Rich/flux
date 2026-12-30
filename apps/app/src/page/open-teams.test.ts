import { expect, test } from 'vitest';

import { openTeams } from './open-teams.ts';

const device = (text: string | null = null) => {
  let kept = text;
  return {
    now: () => kept,
    set: (next: string): void => {
      kept = next;
    },
  };
};

test('this device keeps which teams are unfolded', () => {
  const kept = device();
  const before = openTeams(kept);
  before.set('a', true);
  before.set('b', true);
  before.set('a', false);
  expect([...before.now()]).toEqual(['b']);
  expect([...openTeams(kept).now()]).toEqual(['b']);
  before.set('b', false);
  expect(openTeams(kept).now().size).toBe(0);
});

test('it keeps only so many, the oldest go', () => {
  const kept = device();
  const teams = openTeams(kept);
  for (const at of Array.from({ length: 25 }, (_, index) => index)) teams.set(String(at), true);
  expect([...teams.now()].at(0)).toBe('5');
  expect(teams.now().size).toBe(20);
  expect(kept.now()?.split(' ')).toHaveLength(20);
});

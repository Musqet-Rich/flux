import { expect, test } from 'vitest';

import { teamRole } from './team-role.ts';

const ME = 'boxA-boxA_boxA-boxA_01-s1';
const OTHER = 'boxA-boxA_boxA-boxA_01-s2';

test.each([
  ['the one that the setting names', undefined, ME, 'director'],
  ['one that reports to the Director, whoever that is', 'director', OTHER, 'lead'],
  ['the same while there is no Director', 'director', null, 'lead'],
  ['one that reports to another session', OTHER, null, 'builder'],
  ['one that reports to nobody', null, OTHER, 'ordinary'],
  ['the same before anybody said who the Director is', undefined, undefined, 'ordinary'],
  // Two boxes that could not reach each other could have written that.
  ['one that has a manager, though the setting names it', OTHER, ME, 'builder'],
  ['one whose Lead the setting names', OTHER, OTHER, 'builder'],
] as const)('%s', (_, reportsTo, director, role) => {
  expect(teamRole.of({ session: ME, reportsTo }, director)).toBe(role);
});

test.each([
  ['claude', ['director', 'lead', 'builder', 'ordinary']],
  ['pi', ['builder', 'ordinary']],
  ['one of a later release', ['builder', 'ordinary']],
])('the roles that %s may hold', (agent, may) => {
  const roles = ['director', 'lead', 'builder', 'ordinary'] as const;
  expect(roles.filter((role) => teamRole.mayHold(agent, role))).toEqual(may);
});

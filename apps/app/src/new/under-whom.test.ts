import { expect, test } from 'vitest';

import { idOf, madeRow } from '../../test/made-row.ts';
import type { TeamNow } from '../list/team-now.ts';
import { underWhom } from './under-whom.ts';

const none: TeamNow = { isKnown: true, director: undefined, stamp: null, leads: [], limit: 8 };
const team: TeamNow = {
  ...none,
  director: madeRow('boss'),
  stamp: 4,
  leads: [
    { row: madeRow('Export'), open: 2 },
    { row: madeRow('Docs'), open: 8 },
  ],
};
const { asDirector } = underWhom;
const view = (
  of: TeamNow,
  agent: string,
  wanted: string | null,
  canDirect = true,
): ReturnType<typeof underWhom.view> => underWhom.view(of, { agent, canDirect }, wanted);
const names = (of: TeamNow, agent = 'claude'): string[] =>
  view(of, agent, null).options.map(({ name, isOff }) => (isOff === true ? `- ${name}` : name));

test('offers nobody first, then the roles that the agent may hold', () => {
  expect(names(none)).toEqual(['Nobody', 'Nobody, as the Director']);
  expect(names(team)).toEqual([
    'Nobody',
    'Nobody, as the Director',
    'Director',
    'Lead: Export',
    '- Lead: Docs (8 of 8)',
  ]);
  expect(names(team, 'pi')).toEqual(['Nobody', 'Lead: Export', '- Lead: Docs (8 of 8)']);
});

test('one that has as many as it may cannot be chosen, and says how many', () => {
  expect(names({ ...team, limit: 2 }).slice(2)).toEqual([
    '- Director (2 of 2)',
    '- Lead: Export (2 of 2)',
    '- Lead: Docs (8 of 2)',
  ]);
  expect(names({ ...team, limit: null }).slice(2)).toEqual([
    'Director',
    'Lead: Export',
    'Lead: Docs',
  ]);
});

test('while nobody knows who the Director is, none can be made', () => {
  expect(names({ ...none, isKnown: false })).toEqual(['Nobody']);
});

test('a box that cannot open the Director is not asked to, and that is said', () => {
  const { options, under, note } = view(team, 'claude', asDirector, false);
  expect(options.map(({ name }) => name)).not.toContain('Nobody, as the Director');
  expect(under).toBeUndefined();
  expect(note).toBe('This box cannot open the Director, so it reports to nobody.');
});

test('the choice is what the box is asked for', () => {
  expect(view(team, 'claude', null)).toMatchObject({ value: null, under: undefined });
  expect(view(team, 'claude', 'director').under).toEqual({ reportsTo: 'director' });
  expect(view(team, 'claude', idOf('Export')).under).toEqual({ reportsTo: idOf('Export') });
});

test('says what becomes of the Director there is before another is opened', () => {
  expect(view(team, 'claude', asDirector)).toMatchObject({
    under: { asDirector: { stamp: 4 } },
    note: '“boss” becomes an ordinary session, and the Leads report to the new one.',
  });
  expect(view(none, 'claude', asDirector)).toMatchObject({
    under: { asDirector: { stamp: null } },
    note: undefined,
  });
});

test.each([
  [
    'a Director that is gone',
    none,
    'claude',
    'director',
    'The Director that was chosen is not there any more, so it reports to nobody.',
  ],
  [
    'a Lead that is gone',
    none,
    'claude',
    idOf('Export'),
    'The Lead that was chosen is not there any more, so it reports to nobody.',
  ],
  [
    'a Lead that is full by now',
    team,
    'claude',
    idOf('Docs'),
    'No more can be opened under Lead: Docs (8 of 8), so it reports to nobody.',
  ],
  [
    'the Director, while it is not known whether there is one,',
    { ...none, isKnown: false },
    'claude',
    asDirector,
    'Nobody knows yet who the Director is, so it reports to nobody.',
  ],
  [
    'an agent that cannot be a Lead',
    team,
    'pi',
    'director',
    'Pi cannot be a Lead yet, so it reports to nobody.',
  ],
  [
    'an agent that cannot be the Director',
    team,
    'pi',
    asDirector,
    'Pi cannot be the Director yet, so it reports to nobody.',
  ],
])('%s leaves the choice, and it is said', (_name, now, agent, wanted, note) => {
  expect(view(now, agent, wanted)).toMatchObject({ value: null, under: undefined, note });
});

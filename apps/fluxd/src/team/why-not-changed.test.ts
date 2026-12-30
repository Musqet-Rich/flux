import type { Requests } from '@flux/protocol';
import { expect, test } from 'vitest';

import { teamWorld } from '../../test/team-world.ts';
import { whyNotChanged } from './why-not-changed.ts';

type Change = Requests['value.set']['params'];

const place = (session: string, to: string | null): Change => ({
  kind: 'session.mark',
  session,
  body: { name: 'place', value: to === null ? null : { place: to } },
  stamp: null,
});
const deletion = (session: string, deleted = true): Change => ({
  kind: 'session.deleted',
  session,
  body: { deleted },
  stamp: null,
});
const choice = (value: unknown): Change => ({
  kind: 'setting',
  body: { name: 'director', value },
  stamp: null,
});

test('the Director is not deleted, settled or snoozed until there is another', async () => {
  const { log, add, direct } = await teamWorld();
  const [boss, next] = [add('boss'), add('next')];
  direct(boss);
  expect(whyNotChanged(log, deletion(boss))).toContain('Choose another one');
  for (const to of ['settled', 'snoozed']) {
    expect(whyNotChanged(log, place(boss, to))).toBe('The Director cannot be settled or snoozed.');
  }
  expect(whyNotChanged(log, place(boss, 'normal'))).toBeUndefined();
  direct(next);
  expect(whyNotChanged(log, deletion(boss))).toBeUndefined();
});

test('a Lead is not settled or deleted while it has open Builders, and can be snoozed', async () => {
  const { log, add, settle, erase } = await teamWorld();
  const lead = add('lead', 'director');
  const [one, two] = [add('one', lead), add('two', lead)];
  add('of another', add('other', 'director'));
  expect(whyNotChanged(log, place(lead, 'settled'))).toContain('2 open Builders');
  expect(whyNotChanged(log, place(lead, 'snoozed'))).toBeUndefined();
  expect(whyNotChanged(log, deletion(lead, false))).toBeUndefined();
  settle(one);
  expect(whyNotChanged(log, deletion(lead))).toContain('an open Builder');
  erase(two);
  expect(whyNotChanged(log, deletion(lead))).toBeUndefined();
  expect(whyNotChanged(log, place(lead, 'settled'))).toBeUndefined();
});

test('Builders and ordinary sessions, and all other marks, are no business of the team', async () => {
  const { log, add } = await teamWorld();
  const lead = add('lead', 'director');
  const title: Change = { ...place(lead, null), body: { name: 'title', value: 'settled' } };
  for (const session of [add('builder', lead), add('free'), `${lead}-nobody`]) {
    expect(whyNotChanged(log, deletion(session))).toBeUndefined();
    expect(whyNotChanged(log, place(session, 'settled'))).toBeUndefined();
  }
  expect(whyNotChanged(log, title)).toBeUndefined();
  expect(whyNotChanged(log, place(lead, null))).toBeUndefined();
});

test('the Director is one that is there, reports to nobody, and is of a kind that may be', async () => {
  const { log, add, erase } = await teamWorld();
  const gone = add('gone');
  erase(gone);
  expect(whyNotChanged(log, choice(add('free')))).toBeUndefined();
  expect(whyNotChanged(log, choice(null))).toBeUndefined();
  expect(whyNotChanged(log, choice(gone))).toContain('no such session');
  expect(whyNotChanged(log, choice(`${gone}-x`))).toContain('no such session');
  expect(whyNotChanged(log, choice(add('lead', 'director')))).toContain('reports to another');
  expect(whyNotChanged(log, choice(add('small', undefined, 'pi')))).toContain('kind of agent');
});

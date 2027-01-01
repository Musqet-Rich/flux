import type { Requests } from '@flux/protocol';
import { settings } from '@flux/protocol';
import { expect, onTestFinished, test } from 'vitest';

import { BOX, boxLog } from '../../test/box-log.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { changeValue } from './change-value.ts';

type Change = Requests['value.set']['params'];

const APP = 'app:made-up';
const DIRECTOR = `session:${BOX}-1`;
const now = (): number => 1000;

const withAccounts = async (): Promise<Parameters<typeof changeValue>[0]> => {
  const { store } = boxLog(await tempFolder(), now);
  onTestFinished(store.close);
  store.append(
    (['subscription', 'api'] as const).map((type) => ({
      kind: 'account',
      body: { id: type, name: type, type },
    })),
  );
  store.append([{ kind: 'setting', body: { name: 'director', value: `${BOX}-1` } }]);
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  store.append(
    ['1', '3'].map((id) => ({ kind: 'session.created', session: `${BOX}-${id}`, body })),
  );
  return { log: store, now };
};

const setting = (name: string, value: unknown): Change => ({
  kind: 'setting',
  body: { name, value },
  stamp: null,
});
const ofBox = (
  sort: 'current' | 'next' | 'sign-in' | 'go-back-from-api' | 'name',
  value: unknown,
): Change =>
  setting(settings.writeName({ sort, box: BOX, ...(sort === 'sign-in' && { of: 'a' }) }), value);
const mark = (name: string, value: unknown): Change => ({
  kind: 'session.mark',
  session: `${BOX}-1`,
  body: { name, value },
  stamp: null,
});

test('the time of a place in the inbox is by the clock of this box', async () => {
  const change = { ...mark('place', { place: 'settled', at: 5 }), session: `${BOX}-3` };
  expect(changeValue(await withAccounts(), change, APP)).toEqual({
    body: { name: 'place', value: { place: 'settled', at: 1000 } },
  });
});

test('with an app it is the operator who put it there, also if its manager did it before', async () => {
  const parts = await withAccounts();
  const change = { ...mark('place', { place: 'normal', by: DIRECTOR }), session: `${BOX}-3` };
  const theirs = { name: 'place', value: { place: 'normal', at: 1000, by: null } };
  expect(changeValue(parts, change, APP)).toEqual({ body: theirs });
  const value = { place: 'settled', at: 900, by: `${BOX}-1` };
  parts.log.append([{ kind: 'session.mark', session: `${BOX}-3`, body: { name: 'place', value } }]);
  const [stamp = null] = parts.log.values('session.mark', `${BOX}-3`).map((one) => one.stamp);
  const again = { ...change, body: { name: 'place', value: { place: 'normal' } } };
  expect(changeValue(parts, { ...again, stamp }, APP)).toEqual({
    body: theirs,
  });
});

test.each([
  ['a place that is taken away', mark('place', null)],
  ['another mark', mark('order', 5)],
  ['a title that is taken back', mark('title', null)],
  ['an account that costs money', ofBox('current', 'api')],
  ['an answer about a sign-in', ofBox('sign-in', null)],
  ['what a box is called', ofBox('name', 'Harbour')],
])('from an app, %s is written as it is', async (_, change) => {
  expect(changeValue(await withAccounts(), change, APP)).toEqual({ body: change.body });
});

test.each([
  ['as it is typed', 'Mend the gate', 'Mend the gate'],
  ['without the spaces around it', '  Mend it \t', 'Mend it'],
  ['as one line', '\n Mend\tit \nnow', 'Mend it'],
  ['without what controls a terminal', '\u001B[1mMend\u0007 it\u009B', '[1mMend  it'],
  ['with the signs that join it', '👩\u200D👧 \u200Bgate', '👩\u200D👧 \u200Bgate'],
  ['no longer than one from an agent', 'é'.repeat(300), 'é'.repeat(200)],
])('a title from an app is the operator’s, and written %s', async (_, typed, value) => {
  const { log } = await withAccounts();
  const change = mark('title', typed);
  const written = { body: { name: 'title', value, by: null } };
  expect(changeValue({ log, now }, change, APP)).toEqual(written);
  // Also if its manager gave it the one before, and whatever the app says of that.
  const theirs = { name: 'title', value: 'x', by: DIRECTOR.slice('session:'.length) };
  const [{ stamp } = { stamp: null }] = log.append([
    { kind: 'session.mark', session: `${BOX}-1`, body: theirs },
  ]);
  const again = { ...change, body: { ...change.body, by: theirs.by }, stamp };
  expect(changeValue({ log, now }, again, APP)).toEqual(written);
});

test.each(['', ' \n\t ', '\u0007', '\u200B', '\u202E', '\u2060', '\u3164'])(
  'a title of nothing (%j) is refused in words',
  async (typed) => {
    expect(changeValue(await withAccounts(), mark('title', typed), APP)).toEqual({
      refused: 'not_allowed',
      text: 'A session needs a name.',
    });
  },
);

test.each([
  ['a subscription as current', ofBox('current', 'subscription')],
  ['a subscription as next', ofBox('next', 'subscription')],
  ['no account', ofBox('current', null)],
])('the Director may set %s', async (_, change) => {
  expect(changeValue(await withAccounts(), change, DIRECTOR)).toEqual({ body: change.body });
});

test.each<[string, Change]>([
  ['an account that costs money as current', ofBox('current', 'api')],
  ['one as next', ofBox('next', 'api')],
  ['an account that nobody knows', ofBox('current', 'other')],
  ['an answer about a sign-in', ofBox('sign-in', null)],
  ['what a box is called', ofBox('name', 'Harbour')],
  ['that a box goes by its computer again', ofBox('name', null)],
  ['whether a box leaves an account that costs money', ofBox('go-back-from-api', false)],
  ['who the Director is', setting('director', null)],
  ['a name that means nothing', setting('made/up', 1)],
  ['no name', { kind: 'setting', body: {}, stamp: null }],
  ['an account', { kind: 'account', body: { id: 'a' }, stamp: null }],
  ['a deletion', { kind: 'session.deleted', session: `${BOX}-1`, body: {}, stamp: 1 }],
  ['another account, by its name', { kind: 'account', body: { name: 'current' }, stamp: null }],
  ['a title', mark('title', 'A title')],
  ['a mark by the name of a setting', mark(`box/${BOX}/current`, null)],
  ['a setting of all boxes', setting('settle-after', 5)],
  ['what every box must understand', setting('required/anything', true)],
  ['the relays', setting('relays', ['https://relay.invalid'])],
])('the Director may not set %s', async (_, change) => {
  expect(changeValue(await withAccounts(), change, DIRECTOR)).toEqual({ refused: 'not_allowed' });
});

test('what the Director did not see stands, and it hears what that is', async () => {
  const { log } = await withAccounts();
  const pick = ofBox('current', 'subscription');
  const { kind, body } = pick;
  log.append([{ kind, body }]);
  const force = log.values('setting').find((one) => one.body.name === body['name']);
  expect(changeValue({ log, now }, ofBox('current', null), DIRECTOR)).toEqual({
    refused: 'newer',
    entry: force?.text,
  });
  expect(changeValue({ log, now }, pick, DIRECTOR)).toEqual({ stamp: force?.stamp });
  // Whoever may not change it does not hear what it is.
  expect(changeValue({ log, now }, pick, `session:${BOX}-2`)).toEqual({ refused: 'not_allowed' });
});

test('what the team does not allow is refused, and the person hears why', async () => {
  const world = await withAccounts();
  const change = mark('place', { place: 'settled' });
  expect(changeValue(world, change, APP)).toEqual({
    refused: 'not_allowed',
    text: 'The Director cannot be settled or snoozed.',
  });
});

test('no other session may set anything', async () => {
  const change = ofBox('current', 'subscription');
  expect(changeValue(await withAccounts(), change, `session:${BOX}-2`)).toEqual({
    refused: 'not_allowed',
  });
});

test('without a Director no session is taken for it', async () => {
  const { log } = await withAccounts();
  log.append([{ kind: 'setting', body: { name: 'director', value: null } }]);
  expect(changeValue({ log, now }, ofBox('current', null), 'session:null')).toEqual({
    refused: 'not_allowed',
  });
});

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
  return { log: store, now };
};

const setting = (name: string, value: unknown): Change => ({
  kind: 'setting',
  body: { name, value },
  stamp: null,
});
const ofBox = (sort: 'current' | 'next' | 'sign-in' | 'go-back-from-api', value: unknown): Change =>
  setting(settings.writeName({ sort, box: BOX, ...(sort === 'sign-in' && { of: 'a' }) }), value);
const mark = (name: string, value: unknown): Change => ({
  kind: 'session.mark',
  session: `${BOX}-1`,
  body: { name, value },
  stamp: null,
});

test('the time of a place in the inbox is by the clock of this box', async () => {
  const change = mark('place', { place: 'settled', at: 5 });
  expect(changeValue(await withAccounts(), change, APP)).toEqual({
    body: { name: 'place', value: { place: 'settled', at: 1000 } },
  });
});

test.each([
  ['a place that is taken away', mark('place', null)],
  ['another mark', mark('title', 'A title')],
  ['an account that costs money', ofBox('current', 'api')],
  ['an answer about a sign-in', ofBox('sign-in', null)],
])('from an app, %s is written as it is', async (_, change) => {
  expect(changeValue(await withAccounts(), change, APP)).toEqual({ body: change.body });
});

test.each([
  ['a subscription as current', ofBox('current', 'subscription')],
  ['a subscription as next', ofBox('next', 'subscription')],
  ['no account', ofBox('current', null)],
  ['a title', mark('title', 'A title')],
  ['a setting of all boxes', setting('settle-after', 5)],
])('a session may set %s', async (_, change) => {
  expect(changeValue(await withAccounts(), change, DIRECTOR)).toEqual({ body: change.body });
});

test.each<[string, Change]>([
  ['an account that costs money as current', ofBox('current', 'api')],
  ['one as next', ofBox('next', 'api')],
  ['an account that nobody knows', ofBox('current', 'other')],
  ['an answer about a sign-in', ofBox('sign-in', null)],
  ['whether a box leaves an account that costs money', ofBox('go-back-from-api', false)],
  ['who the Director is', setting('director', null)],
  ['a name that means nothing', setting('made/up', 1)],
  ['no name', { kind: 'setting', body: {}, stamp: null }],
  ['an account', { kind: 'account', body: { id: 'a' }, stamp: null }],
  ['a deletion', { kind: 'session.deleted', session: `${BOX}-1`, body: {}, stamp: 1 }],
])('a session may not set %s', async (_, change) => {
  expect(changeValue(await withAccounts(), change, DIRECTOR)).toEqual({ refused: 'not_allowed' });
});

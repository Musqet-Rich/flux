import { type FoundSignIn, settings } from '@flux/protocol';
import { expect, onTestFinished, test } from 'vitest';

import { BOX, boxLog } from '../../test/box-log.ts';
import { signIns } from '../../test/sign-ins.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { SignInFound } from '../agent/agent.ts';
import type { LogStore } from '../log/log-store.ts';
import { boxAccounts } from './box-accounts.ts';
import { judgeSignIn, type SignInVerdict } from './judge-sign-in.ts';

const { address, and, cloud, idOf, key, managed, nobody, repoKey, subscription } = signIns;
const now = (): number => 1000;

const logOf = async (): Promise<LogStore> => {
  const { store } = boxLog(await tempFolder(), now);
  onTestFinished(store.close);
  return store;
};

const judge = (log: LogStore, found: SignInFound): SignInVerdict =>
  judgeSignIn({ log, box: BOX, accounts: boxAccounts(log, BOX, now) }, found);

const why = (verdict: SignInVerdict): unknown => (verdict.go ? 'go' : verdict.state.why);

const asking = (verdict: SignInVerdict): readonly FoundSignIn[] =>
  verdict.go ? [] : (verdict.state.foundSignIns ?? []);

const asked = (verdict: SignInVerdict): string[] => asking(verdict).map(({ name }) => name);

// Answers for the first thing found, with this changed in the answer.
const answer = (log: LogStore, found: SignInFound, change: object): void => {
  const [first] = asking(judge(log, found));
  const { id = '', name, place, from, address: at } = first ?? {};
  const value = { answer: 'use', name, place, from, ...(at && { address: at }), ...change };
  const setting = settings.writeName({ sort: 'sign-in', box: BOX, of: id });
  log.append([{ kind: 'setting', body: { name: setting, value } }]);
};

test('an agent that looks after its sign-ins by itself goes on, and no account is said to pay', async () => {
  const log = await logOf();
  const found: SignInFound = { pays: 'unknown', isItsOwn: true, others: [] };
  expect(judge(log, found)).toEqual({ go: true, agreed: { beside: [] }, payer: {}, entries: [] });
});

test('an answer that is about something else does not count', async () => {
  const log = await logOf();
  answer(log, and(key), { name: 'OTHER' });
  expect(why(judge(log, and(key)))).toBe('sign_in');
  answer(log, and(key), { place: '/other.json' });
  expect(why(judge(log, and(key)))).toBe('sign_in');
  answer(log, and(key), {});
  expect(why(judge(log, and(key)))).toBe('go');
});

test('a yes to an address counts only with what tells it from others', async () => {
  const { hash: _, ...unsafe } = address;
  const log = await logOf();
  answer(log, and(address), { address: null });
  expect(why(judge(log, and(address)))).toBe('sign_in');
  answer(log, and(unsafe), { address: null });
  expect(why(judge(log, and(unsafe)))).toBe('sign_in');
});

test('managed settings cannot be left aside, only agreed to', async () => {
  const log = await logOf();
  answer(log, and(managed), { answer: 'picked' });
  expect(judge(log, and(managed))).toMatchObject({ go: false, isManaged: true });
  answer(log, and(managed), {});
  expect(judge(log, and(managed))).toMatchObject({ go: true, agreed: { beside: [managed] } });
  // They can hide who is signed in. Then nobody can say who pays.
  const hidden: SignInFound = { ...nobody, pays: 'unknown', others: [managed] };
  expect(judge(log, hidden)).toMatchObject({ go: true, payer: {} });
});

test('one set aside is asked about once more if its name is agreed to elsewhere', async () => {
  const log = await logOf();
  const both = and(repoKey, key);
  answer(log, and(repoKey), { answer: 'picked' });
  expect(asked(judge(log, both))).toEqual([key.name]);
  answer(log, and(key), {});
  expect(judge(log, both)).toMatchObject({
    go: false,
    state: { foundSignIns: [{ from: 'repo' }] },
  });
});

test('one of the environment may be set aside, as it is left out there', async () => {
  const log = await logOf();
  answer(log, and(key), { answer: 'picked' });
  answer(log, and(repoKey), {});
  expect(judge(log, and(repoKey, key))).toMatchObject({ go: true, agreed: { pays: repoKey } });
});

test('a name or an address that no entry can hold is told all the same', async () => {
  const log = await logOf();
  const long = { ...key, name: 'K'.repeat(400) };
  const odd = { ...address, origin: 'ftp://server.invalid' };
  const other = { ...address, name: 'OTHER', origin: 'https://server.invalid/path' };
  const verdict = judge(log, and(long, odd, other));
  expect(verdict).toMatchObject({
    state: {
      foundSignIns: [
        { name: 'K'.repeat(300) },
        { address: { origin: null, hash: null } },
        { address: { origin: null, hash: null } },
      ],
    },
  });
});

test('an account that cannot be told from others is not used', async () => {
  const log = await logOf();
  const { organisation: _, ...account } = subscription.account;
  const verdict = judge(log, { ...subscription, account });
  expect([why(verdict), verdict.entries]).toEqual(['other_account', []]);
});

test('the app can offer the account that is signed in, though another was picked', async () => {
  const log = await logOf();
  const name = settings.writeName({ sort: 'current', box: BOX });
  log.append([{ kind: 'setting', body: { name, value: 'other' } }]);
  const verdict = judge(log, subscription);
  expect(why(verdict)).toBe('other_account');
  const kinds = verdict.entries.map(({ kind }) => kind);
  expect(kinds).toEqual(['account', 'account.state']);
});

test('one that was refused is asked about again, until it is answered anew', async () => {
  const log = await logOf();
  const id = asking(judge(log, and(key)))[0]?.id;
  answer(log, and(key), {});
  const body = { account: `${BOX}.${id}`, signedIn: true, outUntil: 5000, readAt: 1000 };
  log.append([{ kind: 'account.state', body }]);
  expect(asked(judge(log, and(key)))).toEqual([key.name]);
  answer(log, and(key), {});
  expect(why(judge(log, and(key)))).toBe('go');
});

test('only one can pay, so two that were agreed to are asked about again', async () => {
  const log = await logOf();
  answer(log, and(key), {});
  answer(log, and(cloud), {});
  expect(asked(judge(log, and(key, cloud)))).toEqual([key.name, cloud.name]);
});

test('an account that ran out after it was picked is not tried, until it is picked again', async () => {
  const log = await logOf();
  const account = signIns.idOf(subscription);
  const pick = (): void => {
    const name = settings.writeName({ sort: 'current', box: BOX });
    log.append([{ kind: 'setting', body: { name, value: account } }]);
  };
  pick();
  expect(why(judge(log, subscription))).toBe('go');
  const body = { account, signedIn: true, outUntil: 5000, readAt: 1000 };
  log.append([{ kind: 'account.state', body }]);
  expect(why(judge(log, subscription))).toBe('no_account');
  pick();
  expect(why(judge(log, subscription))).toBe('go');
});

test('signed out is written of the picked account too, and not only of the one used last', async () => {
  const log = await logOf();
  log.append([
    ...['picked', 'last'].map((account) => ({
      kind: 'account.state' as const,
      body: { account, signedIn: true, readAt: 1 },
    })),
    { kind: 'account.using', body: { account: 'last' } },
    {
      kind: 'setting',
      body: { name: settings.writeName({ sort: 'current', box: BOX }), value: 'picked' },
    },
  ]);
  const written = { signedIn: false, outUntil: 0, readAt: 1000 };
  const { entries } = judge(log, nobody);
  expect(entries).toEqual([
    { kind: 'account.state', body: { account: 'last', ...written } },
    { kind: 'account.state', body: { account: 'picked', ...written } },
  ]);
  log.append(entries);
  expect(judge(log, nobody).entries).toEqual([]);
});

const unsure: SignInFound = { ...nobody, isUnsure: true };

test('a no that is in doubt is no answer, and nothing is written', async () => {
  const log = await logOf();
  log.append(boxAccounts(log, BOX, now).seen(idOf(subscription), subscription.account, true));
  const verdict = judge(log, unsure);
  expect(verdict).toMatchObject({ go: false, state: { run: 'needs_you', why: 'no_answer' } });
  expect(verdict.entries).toEqual([]);
});

test('but not once the account was refused, as then it is known', async () => {
  const log = await logOf();
  const accounts = boxAccounts(log, BOX, now);
  log.append(accounts.seen(idOf(subscription), subscription.account, true));
  log.append(accounts.signedOut(idOf(subscription)));
  expect(judge(log, unsure)).toMatchObject({
    go: false,
    state: { run: 'waiting_for_account', why: 'no_account' },
    entries: [],
  });
});

test('that nobody is signed in is written with it', async () => {
  const log = await logOf();
  log.append(boxAccounts(log, BOX, now).seen(idOf(subscription), subscription.account, true));
  expect(judge(log, nobody)).toMatchObject({
    go: false,
    state: { why: 'no_account' },
    entries: [{ body: { account: idOf(subscription), signedIn: false } }],
  });
});

test('if it is signed in to what Flux does not know, nobody is written as signed out', async () => {
  const log = await logOf();
  log.append(boxAccounts(log, BOX, now).seen(idOf(subscription), subscription.account, true));
  expect(judge(log, { pays: 'unknown', others: [] })).toMatchObject({
    state: { why: 'no_account' },
    entries: [],
  });
});

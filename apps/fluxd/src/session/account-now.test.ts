import { settings } from '@flux/protocol';
import { onTestFinished, expect, test } from 'vitest';

import { BOX, boxLog } from '../../test/box-log.ts';
import { signIns } from '../../test/sign-ins.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { SignInFound } from '../agent/agent.ts';
import { AgentUnusableError } from '../agent/agent-unusable-error.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { LogStore } from '../log/log-store.ts';
import { type AccountNow, accountNow } from './account-now.ts';

const { and, api, key, nobody, subscription } = signIns;
const now = (): number => 1000;
const agent = scriptedAgent(() => []);

const logOf = async (): Promise<LogStore> => {
  const { store } = boxLog(await tempFolder(), now);
  onTestFinished(store.close);
  return store;
};
const look = (log: LogStore, signIn: () => Promise<SignInFound>): Promise<AccountNow> =>
  accountNow(
    { agent: { ...agent, signIn }, ownModel: 'large' },
    { log, box: BOX, now, reposFolder: '/', signIn: () => ({ env: {} }) },
  );
// Looks, writes what is news, and says of what kind that was.
const news = async (log: LogStore, found: SignInFound): Promise<string[]> => {
  const { entries } = await look(log, () => Promise.resolve(found));
  if (entries.length > 0) log.append(entries);
  return entries.map(({ kind }) => kind);
};
const pick = (log: LogStore, value: string): void => {
  const name = settings.writeName({ sort: 'current', box: BOX });
  log.append([{ kind: 'setting', body: { name, value } }]);
};
const signedIn = (log: LogStore): unknown =>
  Object.fromEntries(
    log.values('account.state').map(({ body }) => [body.account, body.signedIn] as const),
  );
const using = (log: LogStore): unknown[] =>
  log.values('account.using').map(({ body }) => body.account);

test('a subscription is written with its state and as the one in use, and only once', async () => {
  const log = await logOf();
  expect(await news(log, subscription)).toEqual(['account', 'account.state', 'account.using']);
  expect(using(log)).toEqual([signIns.idOf(subscription)]);
  expect(log.values('setting')).toEqual([]);
  expect(await news(log, subscription)).toEqual([]);
});

test('an API account is written, but never as the one in use, unless it was picked', async () => {
  const log = await logOf();
  expect(await news(log, api)).toEqual(['account', 'account.state']);
  expect(await news(log, api)).toEqual([]);
  pick(log, signIns.idOf(api));
  expect(await news(log, api)).toEqual(['account.using']);
});

test('another one than the picked or the last one can be offered, and changes neither', async () => {
  const log = await logOf();
  await news(log, subscription);
  expect(await news(log, api)).toEqual(['account.state', 'account', 'account.state']);
  expect(signedIn(log)).toEqual({ [signIns.idOf(subscription)]: false, [signIns.idOf(api)]: true });
  expect(using(log)).toEqual([signIns.idOf(subscription)]);
});

test('one that has run out stays so', async () => {
  const log = await logOf();
  await news(log, subscription);
  const account = signIns.idOf(subscription);
  log.append([
    { kind: 'account.state', body: { account, signedIn: true, outUntil: 5000, readAt: 1000 } },
  ]);
  expect(await news(log, subscription)).toEqual([]);
});

test('nothing is written of an account if a key has to be asked about first', async () => {
  const log = await logOf();
  expect(await news(log, and(key))).toEqual([]);
  // One that was heard of is there again, whoever pays.
  await news(log, subscription);
  await news(log, nobody);
  expect(await news(log, and(key))).toEqual(['account.state']);
  expect(signedIn(log)).toEqual({ [signIns.idOf(subscription)]: true });
});

test('if nobody is signed in, that is written of all that were, and only once', async () => {
  const log = await logOf();
  expect(await news(log, nobody)).toEqual([]);
  await news(log, subscription);
  expect(await news(log, nobody)).toEqual(['account.state']);
  expect(signedIn(log)).toEqual({ [signIns.idOf(subscription)]: false });
  expect(await news(log, nobody)).toEqual([]);
});

test('if that is in doubt, nothing is written, and it is not known', async () => {
  const log = await logOf();
  await news(log, subscription);
  const doubt: SignInFound = { ...nobody, isUnsure: true };
  expect(await look(log, () => Promise.resolve(doubt))).toEqual({ entries: [], isKnown: false });
});

test('what stands for a key is never said to be signed out', async () => {
  const log = await logOf();
  const account = `${BOX}.a-key`;
  log.append([{ kind: 'account.state', body: { account, signedIn: true, readAt: 1000 } }]);
  expect(await news(log, nobody)).toEqual([]);
});

test('nothing is written if the agent cannot be used or gives no answer', async () => {
  const log = await logOf();
  for (const error of [new AgentUnusableError('It is too old.'), new TypeError('made up')]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    expect((await look(log, () => Promise.reject(error))).entries).toEqual([]);
  }
});

test('a look takes back no refusal of an account that it still finds', async () => {
  const log = await logOf();
  await news(log, subscription);
  const account = signIns.idOf(subscription);
  log.append([{ kind: 'account.state', body: { account, signedIn: false, readAt: 1000 } }]);
  expect(await news(log, subscription)).toEqual([]);
  // Somebody signed out and in again.
  await news(log, nobody);
  await news(log, subscription);
  expect(signedIn(log)).toEqual({ [account]: true });
});

test('a look leaves it as it is why an account ran out, and a time that is over', async () => {
  const log = await logOf();
  await news(log, subscription);
  const ran = { account: signIns.idOf(subscription), signedIn: true, readAt: 1000 };
  const out = { why: 'limit', resets: 500 };
  log.append([{ kind: 'account.state', body: { ...ran, outUntil: 500, out } }]);
  expect(await news(log, subscription)).toEqual([]);
});

import { settings } from '@flux/protocol';
import { onTestFinished, expect, test } from 'vitest';

import { BOX, boxLog } from '../../test/box-log.ts';
import { signIns } from '../../test/sign-ins.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { SignInFound } from '../agent/agent.ts';
import { AgentUnusableError } from '../agent/agent-unusable-error.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { accountAtStart } from './account-at-start.ts';

const { and, api, key, nobody, subscription } = signIns;
const now = (): number => 1000;
const agent = scriptedAgent(() => []);

const logOf = async (): Promise<LogStore> => {
  const { store } = boxLog(await tempFolder(), now);
  onTestFinished(store.close);
  return store;
};
const look = (log: LogStore, signIn: () => Promise<SignInFound>): Promise<readonly Draft[]> =>
  accountAtStart(
    { agent: { ...agent, signIn }, ownModel: 'large' },
    { log, box: BOX, now, reposFolder: '/', signIn: () => ({ env: {} }) },
  );
// Looks, writes what is news, and says of what kind that was.
const news = async (log: LogStore, found: SignInFound): Promise<string[]> => {
  const entries = await look(log, () => Promise.resolve(found));
  if (entries.length > 0) log.append(entries);
  return entries.map(({ kind }) => kind);
};
const pick = (log: LogStore, value: string): void => {
  const name = settings.writeName({ sort: 'current', box: BOX });
  log.append([{ kind: 'setting', body: { name, value } }]);
};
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
  expect(await news(log, api)).toEqual(['account', 'account.state']);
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

test('nothing is written if a key has to be asked about, or nobody is signed in', async () => {
  const log = await logOf();
  expect(await news(log, and(key))).toEqual([]);
  await news(log, subscription);
  expect(await news(log, nobody)).toEqual([]);
});

test('nothing is written if the agent cannot be used or gives no answer', async () => {
  const log = await logOf();
  for (const error of [new AgentUnusableError('It is too old.'), new TypeError('made up')]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    expect(await look(log, () => Promise.reject(error))).toEqual([]);
  }
});

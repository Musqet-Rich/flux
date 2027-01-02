import { expect, onTestFinished, test } from 'vitest';

import { BOX, boxLog } from '../../test/box-log.ts';
import { signIns } from '../../test/sign-ins.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { Draft } from '../log/log-store.ts';
import { type BoxAccounts, boxAccounts } from './box-accounts.ts';

const { api, idOf, subscription } = signIns;
const [plan, paid] = [idOf(subscription), idOf(api)];

const now = (): number => 1000;

const world = async (): Promise<{
  accounts: BoxAccounts;
  write: (drafts: readonly Draft[]) => void;
  state: (account: string) => object | undefined;
}> => {
  const { store } = boxLog(await tempFolder(), now);
  onTestFinished(store.close);
  return {
    accounts: boxAccounts(store, BOX, now),
    write: (drafts) => {
      if (drafts.length > 0) store.append(drafts);
    },
    state: (account) =>
      store.values('account.state').find(({ body }) => body.account === account)?.body,
  };
};

test('one that only is not there any more was not refused, and one that was refused is', async () => {
  const { accounts, write, state } = await world();
  write(accounts.seen(plan, subscription.account, true));
  write(accounts.seen(paid, api.account, false));
  expect(state(plan)).toMatchObject({ signedIn: false, outUntil: 0 });
  expect([accounts.wasRefused(plan), accounts.isSignedOut()]).toEqual([false, true]);
  // A turn that is refused says more, so that is news.
  write(accounts.signedOut(plan));
  expect(accounts.wasRefused(plan)).toBe(true);
  expect(accounts.signedOut(plan)).toEqual([]);
});

test('one that is there again is as it was before', async () => {
  const { accounts, write, state } = await world();
  write(accounts.seen(plan, subscription.account, true));
  write(accounts.signedOutAll());
  write(accounts.seen(plan, subscription.account, false));
  expect(state(plan)).toMatchObject({ signedIn: true, outUntil: null });
  expect(accounts.seen(plan, subscription.account, true)).toEqual([]);
});

test('until when one is used up stays known while it is not there, and once it is there again', async () => {
  const { accounts, write, state } = await world();
  write(accounts.seen(plan, subscription.account, true));
  write([accounts.ranOut(plan, 5000, { why: 'limit', resets: 5000 })]);
  write(accounts.signedOutAll());
  expect(state(plan)).toMatchObject({ signedIn: false, outUntil: 5000 });
  write(accounts.seen(plan, subscription.account, false));
  expect(state(plan)).toMatchObject({ signedIn: true, outUntil: 5000 });
  expect(accounts.isOut(plan)).toBe(true);
});

test('one that was never heard of is not known to be signed out', async () => {
  const { accounts } = await world();
  expect([accounts.isHeardOf(plan), accounts.isSignedOut()]).toEqual([false, false]);
  expect(accounts.signedOutAll()).toEqual([]);
});

const until = (time: number): typeof subscription.account & { signedInUntil: number } => ({
  ...subscription.account,
  signedInUntil: time,
});
const late = 10 * 24 * 60 * 60_000;

test('a refusal stands for whoever only looks, and not for a turn that runs on it', async () => {
  const { accounts, write, state } = await world();
  write(accounts.seen(plan, until(late), true));
  write(accounts.signedOut(plan));
  // The agent still says that it is signed in there.
  expect(accounts.seen(plan, until(late), false)).toEqual([]);
  write(accounts.seen(plan, until(late), true));
  expect(state(plan)).toMatchObject({ signedIn: true, outUntil: null });
});

test.each<[string, (accounts: BoxAccounts) => Draft[], number]>([
  ['the sign-in has another end', () => [], late + 1],
  ['nobody was there in between', (accounts) => accounts.signedOutAll(), late],
  ['another one was', (accounts) => accounts.seen(paid, api.account, false), late],
])('it is over for whoever looks if %s', async (_, between, end) => {
  const { accounts, write, state } = await world();
  write(accounts.seen(plan, until(late), true));
  write(accounts.signedOut(plan));
  write(between(accounts));
  write(accounts.seen(plan, until(end), false));
  expect(state(plan)).toMatchObject({ signedIn: true });
  expect(accounts.wasRefused(plan)).toBe(false);
});

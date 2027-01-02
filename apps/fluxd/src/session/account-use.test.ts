import type { AccountState } from '@flux/protocol';
import { expect, onTestFinished, test } from 'vitest';

import { BOX, type BoxLog, boxLog } from '../../test/box-log.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { PartUsed } from '../agent/agent.ts';
import { accountUse } from './account-use.ts';
import type { AccountUse } from './session-parts.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const start = Date.UTC(2027, 0, 4, 12);
const team = 'org/team@example.com/subscription';
const other = 'org/other@example.com/subscription';

interface World {
  readonly use: AccountUse;
  // As if fluxd had been started again.
  readonly again: () => AccountUse;
  readonly pass: (time: number) => void;
  readonly says: (state: Partial<AccountState>) => void;
  readonly last: (account?: string) => AccountState | undefined;
  // How many entries were written of it since the start.
  readonly count: () => number;
}

const world = async (): Promise<World> => {
  let time = start;
  const now = (): number => time;
  const { store, bodies }: BoxLog = boxLog(await tempFolder(), now);
  onTestFinished(store.close);
  const says = (state: Partial<AccountState>): void => {
    for (const account of [team, other])
      store.append([
        { kind: 'account.state', body: { account, signedIn: true, ...state, readAt: now() } },
      ]);
  };
  says({});
  const again = (): AccountUse => accountUse({ log: store, live: () => {}, box: BOX, now });
  return {
    use: again(),
    again,
    says,
    pass: (more) => {
      time += more;
    },
    last: (account = team) =>
      store.values('account.state').find(({ body }) => body.account === account)?.body,
    count: () => bodies('account.state').length - 2,
  };
};

const part = (percent: number, resets = start + 2 * hour): PartUsed => ({ percent, resets });

test('both parts are written with their times, and the look at the sign-in stays as old as it is', async () => {
  const { use, pass, last } = await world();
  pass(minute);
  use.heard(team, { fiveHour: part(29), weekly: part(50, start + 3 * day) });
  expect(last()).toEqual({
    account: team,
    signedIn: true,
    fiveHour: 29,
    fiveHourResets: start + 2 * hour,
    weekly: 50,
    weeklyResets: start + 3 * day,
    usageReadAt: start + minute,
    readAt: start,
  });
  expect(last(other)).toEqual({ account: other, signedIn: true, readAt: start });
});

test('what moves within 15 minutes is written after them, and only the newest', async () => {
  const { use, pass, last, count } = await world();
  use.heard(team, { fiveHour: part(10) });
  pass(5 * minute);
  use.heard(team, { fiveHour: part(20) });
  use.heard(team, { fiveHour: part(30) });
  pass(10 * minute - 1);
  use.writeDue();
  expect([last()?.fiveHour, count()]).toEqual([10, 1]);
  pass(1);
  use.writeDue();
  use.writeDue();
  expect(last()).toMatchObject({ fiveHour: 30, usageReadAt: start + 5 * minute });
  expect(count()).toBe(2);
  // Counted from when it was written, not from when it was heard.
  pass(14 * minute);
  use.heard(team, { fiveHour: part(40) });
  expect(count()).toBe(2);
});

test('each account has its own 15 minutes', async () => {
  const { use, last } = await world();
  use.heard(team, { fiveHour: part(10) });
  use.heard(other, { fiveHour: part(70) });
  expect([last()?.fiveHour, last(other)?.fiveHour]).toEqual([10, 70]);
});

test('the 15 minutes outlast a restart, and a clock that was put back does not stretch them', async () => {
  const { use, again, pass, last, count } = await world();
  use.heard(team, { fiveHour: part(10) });
  pass(minute);
  const next = again();
  next.heard(team, { fiveHour: part(20) });
  expect(count()).toBe(1);
  pass(-hour);
  next.writeDue();
  expect(last()?.fiveHour).toBe(20);
});

test('what has not moved is not written again', async () => {
  const { use, pass, count } = await world();
  use.heard(team, { fiveHour: part(10) });
  pass(20 * minute);
  use.heard(team, { fiveHour: part(10) });
  expect(count()).toBe(1);
  // The same part of the next 5 hours is news.
  pass(2 * hour);
  use.heard(team, { fiveHour: part(10, start + 7 * hour) });
  expect(count()).toBe(2);
});

test('a part that is not said leaves the last one as it is', async () => {
  const { use, pass, last } = await world();
  use.heard(team, { weekly: part(50, start + 3 * day) });
  pass(20 * minute);
  use.heard(team, { fiveHour: part(10) });
  expect(last()).toMatchObject({ fiveHour: 10, weekly: 50, weeklyResets: start + 3 * day });
});

test.each([
  ['is over', start],
  ['is further off than 5 hours can be', start + 6 * hour + 1],
  ['is no time at all', Number.NaN],
  // The log would refuse the whole entry, and with it what the agent does next.
  ['is a part of a millisecond', start + hour + 0.5],
])('a part whose time %s is not known', async (_, resets) => {
  const { use, last, count } = await world();
  use.heard(team, { fiveHour: part(10, resets) });
  expect(count()).toBe(0);
  use.heard(team, { fiveHour: part(10, resets), weekly: part(50, start + 8 * day) });
  expect(count()).toBe(0);
  use.heard(team, { fiveHour: part(10, resets), weekly: part(50, start + 7 * day) });
  expect(last()).toMatchObject({ weekly: 50 });
  expect(last()?.fiveHour).toBeUndefined();
});

test('of two parts that wait, neither takes the place of the other', async () => {
  const { use, pass, last } = await world();
  use.heard(team, { fiveHour: part(10) });
  use.heard(team, { weekly: part(50, start + 3 * day) });
  use.heard(team, { fiveHour: part(20) });
  pass(15 * minute);
  use.writeDue();
  expect(last()).toMatchObject({ fiveHour: 20, weekly: 50 });
});

test('what began anew before it could be written is not written', async () => {
  const { use, pass, count } = await world();
  use.heard(team, { fiveHour: part(10) });
  use.heard(team, { fiveHour: part(20, start + 10 * minute) });
  pass(15 * minute);
  use.writeDue();
  expect(count()).toBe(1);
});

test('once it ran out the last numbers are written at once, and say nothing about that', async () => {
  const { use, pass, last } = await world();
  use.heard(team, { fiveHour: part(90) });
  pass(minute);
  use.heard(team, { fiveHour: part(100) });
  expect(last()?.fiveHour).toBe(90);
  use.writeNow(team);
  expect(last()).toMatchObject({ fiveHour: 100, signedIn: true });
  expect(last()?.outUntil).toBeUndefined();
});

test.each([
  ['is out', { outUntil: start + hour, out: { why: 'limit' } }],
  ['was signed out', { signedIn: false }],
])('of an account that %s nothing is written until it is used again', async (_, state) => {
  const { use, last, says, count } = await world();
  says(state);
  const before = count();
  use.heard(team, { fiveHour: part(10) });
  use.writeNow(team);
  expect(count()).toBe(before);
  expect(last()).toMatchObject(state);
  says({ outUntil: null, out: null });
  use.writeDue();
  expect(last()).toMatchObject({ fiveHour: 10, signedIn: true, outUntil: null });
});

test('one that is not there any more gets its numbers, and stays not signed in', async () => {
  const { use, last, says } = await world();
  const gone = { signedIn: false, outUntil: 0 };
  says(gone);
  use.heard(team, { fiveHour: part(10) });
  expect(last()).toMatchObject({ ...gone, fiveHour: 10 });
});

test('an account that this box does not know gets no entry', async () => {
  const { use, last } = await world();
  use.heard('stranger', { fiveHour: part(10) });
  expect(last('stranger')).toBeUndefined();
});

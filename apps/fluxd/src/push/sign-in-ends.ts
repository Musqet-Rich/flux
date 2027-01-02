import type { PushNotice } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { boxAccounts } from '../session/box-accounts.ts';
import { settingOf } from '../session/setting-of.ts';
import type { AccountNotice, AccountNoticeOptions } from './account-notice.ts';
import { boxName } from './box-name.ts';
import { isQuiet } from './is-quiet.ts';
import type { PushTargets } from './push-targets.ts';
import { pushTitle } from './push-title.ts';

export interface EndsOptions extends AccountNoticeOptions {
  // Who can be told.
  readonly targets: Pick<PushTargets, 'goals'>;
}

type EndsNotice = Omit<AccountNotice, 'isTold'>;

interface Ending {
  readonly account: string;
  readonly ends: number;
}

const rowName = 'box:sign-in';
// Of which one a phone has got the notice, by its `since`, and when.
const gotName = 'box:sign-in:got';
const day = 24 * 60 * 60_000;
const ahead = 7 * day;
const list = new Intl.ListFormat('en-GB');

// Once another one is picked, the next turn leaves the one in use, unless the other is signed out.
const worksWith = (store: LogStore, self: string, now: number): Set<string | null> => {
  const { current, using, paying } = boxAccounts(store, self, () => now);
  const isLeft = current() !== null && paying()?.signedIn === true;
  const next = settingOf(store, { sort: 'next', box: self }) ?? null;
  return new Set([current(), next, isLeft ? null : using()]);
};

// Those this box works with, the first to end first. Of one that is signed out or over it is told once
// work stops for it. One without an end has none here, nor does one of which it is not known.
const endingOf = (store: LogStore, self: string, now: number): Ending[] => {
  const mine = worksWith(store, self, now);
  return store
    .values('account.state')
    .filter(({ log, body }) => ids.boxOf(log) === self && body.signedIn && mine.has(body.account))
    .map(({ body }) => ({ account: body.account, ends: body.signInEnds ?? 0 }))
    .filter(({ ends }) => ends > now && ends <= now + ahead)
    .toSorted((a, b) => a.ends - b.ends);
};

const wordsOf = (store: LogStore, self: string, ending: readonly Ending[]): PushNotice => {
  const accounts = store.values('account');
  const names = ending.map(({ account }) => {
    const name = accounts.find(({ body }) => body.id === account)?.body.name ?? '';
    // Without an address it is called by its id, which has more in it than a locked phone is to show.
    return name.trim() === '' || name === account ? 'an account' : pushTitle(name);
  });
  const [what, then] =
    names.length === 1
      ? ['The sign-in', 'ends soon. Sign in again on the box’s page before it ends.']
      : ['The sign-ins', 'end soon. Sign in again on the box’s page before the first one ends.'];
  const at = ending[0]?.ends;
  return {
    title: 'Sign in again soon',
    text: `${what} of ${list.format(names)} on ${boxName(store, self)} ${then}`,
    tag: `${rowName}/${self}`,
    ...(at !== undefined && { at }),
  };
};

// That a sign-in this box works with will end: from 7 days before it, once a day for the box, until
// somebody has signed in again or it is over (5-accounts, 3.1).
export const signInEnds = ({ self, store, file, now, targets }: EndsOptions): EndsNotice => {
  const ending = (): Ending[] => endingOf(store, self, now());
  const got = (): { since: string; at: number } => {
    const [since = '', at = 0] = (file.reason(gotName) ?? '').split(' ');
    return { since, at: Number(at) };
  };
  const setGot = (since: string): void => {
    file.notice({ session: gotName, since: now() }, null, `${since} ${String(now())}`);
  };
  const forget = ({ session }: { session: string }): void => {
    if (session === rowName) file.notice({ session: rowName, since: now() }, null, '');
  };
  // A day counts from when a phone got it, as it may have waited for quiet hours to end.
  const isToday = (): boolean => {
    const { since, at } = got();
    if (now() - at < day) return true;
    const noticed = file.reason(rowName) ?? '';
    return noticed !== since && Math.abs(now() - Number(noticed)) < day;
  };

  return {
    see: () => {
      if (settingOf(store, { sort: 'notifications' })?.['work-stops'] !== true) return;
      if (ending().length === 0) return;
      // The clock was put back, so nobody knows how long ago that was. By one that is years behind
      // until it is put right, nothing ends, and this is not reached.
      if (got().at > now()) setGot(got().since);
      if (isToday() || targets.goals().size === 0) return;
      file.notice({ session: rowName, since: now() }, now(), String(now()));
    },
    judge: ({ session }) => {
      if (session !== rowName) return null;
      const setting = settingOf(store, { sort: 'notifications' });
      const found = ending();
      if (setting?.['work-stops'] !== true || found.length === 0) return 'nothing';
      return isQuiet(setting, now()) ? 'wait' : wordsOf(store, self, found);
    },
    forget,
    came: ({ session, since }) => {
      // The first phone counts.
      if (session === rowName && got().since !== String(since)) setGot(String(since));
    },
    dropped: forget,
  };
};

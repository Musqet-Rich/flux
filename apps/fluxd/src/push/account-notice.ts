import type { AccountState, PushNotice, SessionState } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { type BoxAccounts, boxAccounts } from '../session/box-accounts.ts';
import { hasOtherWay } from '../session/has-other-way.ts';
import { settingOf } from '../session/setting-of.ts';
import { team } from '../team/team.ts';
import { accountWords, type Trouble } from './account-words.ts';
import { isQuiet } from './is-quiet.ts';
import type { Noticed, PushFile } from './push-file.ts';

export interface AccountNoticeOptions {
  // This box.
  readonly self: string;
  readonly store: LogStore;
  readonly file: Pick<PushFile, 'reason' | 'notice'>;
  readonly now: () => number;
}

export interface AccountNotice {
  // Notices that work has stopped. `sessions`: those that may stand otherwise now.
  readonly see: (sessions?: Iterable<string>) => void;
  // What is to be sent of it, as `judgePush` says it. `null`: this is about something else.
  readonly judge: (one: Noticed) => 'nothing' | 'wait' | PushNotice | null;
  // Nothing was told of it after all, so it can be told when it comes back.
  readonly forget: (one: Noticed) => void;
  // A phone has got it.
  readonly came: (one: Noticed) => void;
  // It was over before it got to one more phone. As `forget`, if none has got it.
  readonly dropped: (one: Noticed) => void;
  // Whether the operator was told of the account as it is now.
  readonly isTold: () => boolean;
}

const rowName = 'box:account';
// Of which one a phone has got the notice, by its `since`.
const gotName = 'box:account:got';
// An account that is used up again has a new time by then. One that only moved a little is the same.
const later = 60 * 60_000;

const troubleOf = (accounts: BoxAccounts, now: number): Trouble | undefined => {
  const state = accounts.paying();
  // With another account signed in on this box the sessions ask about that one, which rings by itself.
  if (state?.signedIn === false)
    return accounts.isOtherThere(state.account)
      ? undefined
      : { why: 'signed-out', resets: undefined };
  const why = state?.out?.why;
  if ((state?.outUntil ?? 0) <= now || (why !== 'limit' && why !== 'billing')) return undefined;
  return { why, resets: state?.out?.resets ?? undefined };
};

const waits = ({ run, why }: SessionState): boolean =>
  run === 'waiting_for_account' && why === 'no_account';

const isOurs = (store: LogStore, self: string, session: string | undefined): boolean => {
  const row = session === undefined ? undefined : team.row(store, session);
  return row?.owner === self && team.isThere(row);
};

// The file keeps no account, as its id has the address in it that somebody signed in with.
const reasonOf = ({ why, resets }: Trouble): string => `${why} ${String(resets ?? 0)}`;

const isNews = ({ why, resets = 0 }: Trouble, told: string | undefined): boolean => {
  const [toldWhy, toldResets] = (told ?? '').split(' ');
  return why !== toldWhy || (toldResets !== '0' && resets >= Number(toldResets) + later);
};

// Each try writes that the account can be used before it knows, so only the end of a turn shows it. One
// that was paid with a key, or began before the account was tried again, shows nothing.
const works = (
  { store, self }: Pick<AccountNoticeOptions, 'store' | 'self'>,
  session: string,
  { account, readAt }: AccountState,
): boolean => {
  const turn = store.values('session.state', session)[0]?.body.turn;
  if (turn?.how !== 'finished' || (turn.ended ?? 0) < readAt) return false;
  if (!isOurs(store, self, session)) return false;
  return store.turns(session, 1).some(({ body }) => body.account === account);
};

// That the work of this box has stopped for its account: once for the box, however many sessions
// wait, until a turn came to its end with that account again (5-accounts, 3.3).
export const accountNotice = ({ self, store, file, now }: AccountNoticeOptions): AccountNotice => {
  const accounts = boxAccounts(store, self, now);
  const isStopped = (): boolean =>
    store
      .values('session.state')
      .some(({ session, body }) => waits(body) && isOurs(store, self, session));
  const trouble = (): Trouble | undefined =>
    hasOtherWay() ? undefined : troubleOf(accounts, now());

  const forget = (): void => {
    file.notice({ session: rowName, since: now() }, null, '');
  };
  const hasReason = (): boolean => (file.reason(rowName) ?? '') !== '';

  return {
    see: (sessions = []) => {
      const state = accounts.paying();
      const isFree = state !== undefined && !accounts.wasRefused(state.account);
      if (isFree && hasReason() && [...sessions].some((one) => works({ store, self }, one, state)))
        forget();
      if (settingOf(store, { sort: 'notifications' })?.['work-stops'] !== true) return;
      const found = trouble();
      if (found === undefined || !isNews(found, file.reason(rowName)) || !isStopped()) return;
      file.notice({ session: rowName, since: now() }, now(), reasonOf(found));
    },
    judge: ({ session }) => {
      if (session !== rowName) return null;
      const setting = settingOf(store, { sort: 'notifications' });
      if (setting?.['work-stops'] !== true) return 'nothing';
      const found = trouble();
      if (found === undefined || !isStopped()) return 'nothing';
      return isQuiet(setting, now()) ? 'wait' : accountWords(store, self, found);
    },
    forget: ({ session }) => {
      if (session === rowName) forget();
    },
    came: ({ session, since }) => {
      if (session === rowName) file.notice({ session: gotName, since }, null, String(since));
    },
    dropped: ({ session, since }) => {
      if (session === rowName && file.reason(gotName) !== String(since)) forget();
    },
    isTold: () => {
      const found = trouble();
      return hasReason() && (found === undefined || !isNews(found, file.reason(rowName)));
    },
  };
};

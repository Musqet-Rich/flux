import type { Notifications, PushNotice, SessionRow } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { managerWaits } from '../team/manager-waits.ts';
import type { Patience } from '../team/patience.ts';
import { stoppedBy } from '../team/stopped-by.ts';
import { team } from '../team/team.ts';
import { isQuiet } from './is-quiet.ts';
import type { OneTrouble } from './one-trouble.ts';
import { pushTitle } from './push-title.ts';

export interface StuckRingsOptions {
  store: LogStore;
  patience: Pick<Patience, 'stuckSince' | 'again'>;
  trouble: Pick<OneTrouble, 'teller'>;
  // Whether the phone was told that the account of this box cannot be used.
  isTold: () => boolean;
}

export interface StuckRings {
  // The managers that get nothing now, and above which nobody could be told of that. With since when, and
  // what they were given last: as long as that is the same, one ring is enough.
  now: () => { manager: string; since: number; given: string }[];
  // What is to be sent about one of them, as `judgePush` says it.
  judge: (manager: string, setting: Notifications, now: number) => 'nothing' | 'wait' | PushNotice;
}

const runs = {
  working: 'in a long turn',
  waiting_for_account: 'waiting for an account',
  needs_you: 'waiting for you',
  finished: 'not answering',
};

const howOf = (log: LogStore, { session, state }: SessionRow): string =>
  stoppedBy(log, session) === undefined ? runs[state?.run ?? 'finished'] : 'stopped';

// The Director. Without one, each open Lead.
const tops = (log: LogStore): SessionRow[] => {
  const director = team.director(log);
  if (director) return [director];
  return team.openUnder(log, 'director').filter((row) => team.roleOf(log, row) === 'lead');
};

const lastGiven = (log: LogStore, session: string): string => {
  for (const { body, stamp } of log.newest('queue', session)) {
    const isToAct = body.onlyToKnow !== true && !fluxItem.isOfUpdate(body);
    if (body.status === 'given' && isToAct) return String(stamp);
  }
  return 'never';
};

// A manager that gets nothing for 30 minutes, for whatever reason, and nobody above it that could be woken
// for that: then only the operator can (6-director, 3.5). Not if they stopped it themselves, nor if it is
// for a trouble that the phone was told of.
export const stuckRings = (options: StuckRingsOptions): StuckRings => {
  const { store, patience, trouble, isTold } = options;
  // It waits for the account that the phone was told of, and that is ring enough (5-accounts, 3.3).
  const isHeld = ({ state }: SessionRow): boolean =>
    state?.run === 'waiting_for_account' && state.why === 'no_account' && isTold();
  const sinceOf = (row: SessionRow): number | undefined => {
    const since = patience.stuckSince(row.session, () => managerWaits.now(store, row, patience));
    if (since === undefined || stoppedBy(store, row.session) === 'operator') return undefined;
    return trouble.teller(row) === undefined ? since : undefined;
  };
  return {
    now: () =>
      tops(store).flatMap((row) => {
        // If it still gets nothing once the account works again, that counts from then.
        if (isHeld(row)) patience.again(row.session);
        const since = sinceOf(row);
        const { session: manager } = row;
        return since === undefined ? [] : [{ manager, since, given: lastGiven(store, manager) }];
      }),
    judge: (manager, setting, now) => {
      const row = tops(store).find(({ session }) => session === manager);
      if (!row || sinceOf(row) === undefined || setting['needs-you'] !== true) return 'nothing';
      if (isQuiet(setting, now)) return 'wait';
      const first = managerWaits.first(store, row, patience);
      const about = first && team.row(store, first.session);
      if (!about) return 'nothing';
      const role = team.roleOf(store, row) === 'director' ? 'the Director' : 'its Lead';
      return {
        title: pushTitle(about.title),
        text: `It needs an answer, and ${role} is ${howOf(store, row)}.`,
        tag: first.id,
        session: about.session,
      };
    },
  };
};

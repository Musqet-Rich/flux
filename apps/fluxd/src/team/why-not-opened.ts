import type { CommandArgs, RefusedCode } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { openLimit } from './open-limit.ts';
import { team } from './team.ts';
import { whyNoPlace } from './why-no-place.ts';
import { whyNotDirector } from './why-not-director.ts';

type Asked = Pick<CommandArgs['session.open'], 'agent' | 'reportsTo' | 'asDirector'>;

const asSession = 'session:';

// What a manager opens reports to it, and to nobody else.
const isTheirs = (log: LogStore, by: string, reportsTo: string | null | undefined): boolean => {
  if (!by.startsWith(asSession)) return true;
  const manager = team.row(log, by.slice(asSession.length));
  if (!manager) return false;
  const role = team.roleOf(log, manager);
  return role === 'director'
    ? reportsTo === 'director'
    : role === 'lead' && reportsTo === manager.session;
};

// The operator chose it in place of the one that they saw. A choice that was made since stands. This box
// may not have heard yet of the one that they saw, and then it has nothing that is newer.
const whyNotInstead = (
  log: LogStore,
  asked: Asked,
  { stamp }: { stamp: number | null },
): RefusedCode | undefined => {
  const force = log.values('setting').find(({ body }) => body.name === 'director');
  if (force && force.stamp > (stamp ?? -1)) return 'newer';
  return whyNotDirector(asked) && 'wrong_agent';
};

// Why a session may not be opened as the Director, or under the one it is to report to, if it may not
// (6-director, 2). `by`: who asks, as in the command. The operator can always open one.
export const whyNotOpened = (
  log: LogStore,
  asked: Asked,
  { by, now }: { readonly by: string; readonly now: number },
): RefusedCode | undefined => {
  if (!isTheirs(log, by, asked.reportsTo)) return 'not_allowed';
  if (asked.asDirector) return whyNotInstead(log, asked, asked.asDirector);
  const why = whyNoPlace(log, asked);
  if (why !== undefined || !by.startsWith(asSession)) return why;
  return openLimit.until(log, now) === undefined ? undefined : 'opened_enough';
};

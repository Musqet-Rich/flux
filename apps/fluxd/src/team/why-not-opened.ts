import type { CommandArgs, RefusedCode } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';
import { team } from './team.ts';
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

const whyNoDirector = (log: LogStore): RefusedCode | undefined =>
  team.director(log) ? undefined : 'no_manager';

const whyNoLead = (log: LogStore, session: string): RefusedCode | undefined => {
  const lead = team.row(log, session);
  if (!lead || !team.isThere(lead)) return 'no_manager';
  // No fourth tier: a Builder opens nothing.
  if (team.roleOf(log, lead) !== 'lead') return 'not_a_lead';
  return team.isOpen(lead) ? undefined : 'no_manager';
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
// (6-director, 2).
// `by`: who asks, as in the command. It goes by the log as it is when the command is done, and
// commands are done one after the other, so two that come together are both counted.
export const whyNotOpened = (log: LogStore, asked: Asked, by: string): RefusedCode | undefined => {
  const { agent, reportsTo, asDirector } = asked;
  if (!isTheirs(log, by, reportsTo)) return 'not_allowed';
  if (asDirector) return whyNotInstead(log, asked, asDirector);
  if (typeof reportsTo !== 'string') return undefined;
  const isLead = reportsTo === 'director';
  const why = isLead ? whyNoDirector(log) : whyNoLead(log, reportsTo);
  if (why !== undefined) return why;
  if (!teamRole.mayHold(agent, isLead ? 'lead' : 'builder')) return 'wrong_agent';
  const limit = settingOf(log, { sort: 'team-limit' });
  return limit !== null && team.openUnder(log, reportsTo).length >= limit ? 'team_full' : undefined;
};

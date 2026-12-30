import type { RefusedCode, SessionRow } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';
import { team } from './team.ts';

const whyNoDirector = (log: LogStore): RefusedCode | undefined =>
  team.director(log) ? undefined : 'no_manager';

const whyNoLead = (log: LogStore, session: string): RefusedCode | undefined => {
  const lead = team.row(log, session);
  if (!lead || !team.isThere(lead)) return 'no_manager';
  // No fourth tier: a Builder opens nothing.
  if (team.roleOf(log, lead) !== 'lead') return 'not_a_lead';
  return team.isOpen(lead) ? undefined : 'no_manager';
};

// Why no session may be open under the one it is to report to, or no more, if that is so (6-director, 2).
// For one that is opened and for one that comes back. It goes by the log as it is when the command is
// done, and commands are done one after the other, so two that come together are both counted.
export const whyNoPlace = (
  log: LogStore,
  { agent, reportsTo }: Pick<SessionRow, 'agent' | 'reportsTo'>,
): RefusedCode | undefined => {
  if (typeof reportsTo !== 'string') return undefined;
  const isLead = reportsTo === 'director';
  const why = isLead ? whyNoDirector(log) : whyNoLead(log, reportsTo);
  if (why !== undefined) return why;
  if (!teamRole.mayHold(agent, isLead ? 'lead' : 'builder')) return 'wrong_agent';
  const limit = settingOf(log, { sort: 'team-limit' });
  return limit !== null && team.openUnder(log, reportsTo).length >= limit ? 'team_full' : undefined;
};

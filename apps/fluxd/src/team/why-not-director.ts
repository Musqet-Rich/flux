import type { SessionRow } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

// Why a session may not be the Director, if it may not (6-director, 2), whether it is there already or
// is still to be opened.
export const whyNotDirector = ({
  agent,
  reportsTo,
}: Pick<SessionRow, 'agent' | 'reportsTo'>): 'reports' | 'wrong_agent' | undefined => {
  if (typeof reportsTo === 'string') return 'reports';
  return teamRole.mayHold(agent, 'director') ? undefined : 'wrong_agent';
};

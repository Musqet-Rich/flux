import type { SessionRow } from '@flux/protocol';

// Whether the operator can settle or snooze it. The Director stays where it is, and those with a
// manager are for the manager to put away. While we do not know who the Director is, it may be
// anyone with a team.
export const canPutAway = (
  { session, reportsTo }: Pick<SessionRow, 'session' | 'reportsTo'>,
  hasTeam: boolean,
  director: string | undefined,
): boolean => {
  if (typeof reportsTo === 'string') return false;
  return director === undefined ? !hasTeam : session !== director;
};

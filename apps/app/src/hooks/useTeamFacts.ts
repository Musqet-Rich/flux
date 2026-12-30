import type { SessionRow } from '@flux/protocol';

import type { Fact } from '../details/session-facts.ts';
import { teamFacts } from '../details/team-facts.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useTeam } from './useTeam.ts';
import { useWatched } from './useWatched.ts';

// What a session is in the team, and whom it reports to, kept up to date.
export const useTeamFacts = (
  { connection, navigation }: Pick<AppParts, 'connection' | 'navigation'>,
  row: SessionRow,
): readonly Fact[] => {
  const { sessions } = useWatched(connection.sessions);
  return teamFacts(row, useTeam({ connection }), sessions, navigation.open);
};

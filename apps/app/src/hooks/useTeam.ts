import type { TeamNow } from '../list/team-now.ts';
import { teamNow } from '../list/team-now.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

// Who leads whom, kept up to date.
export const useTeam = ({ connection }: Pick<AppParts, 'connection'>): TeamNow =>
  teamNow(useWatched(connection.sessions).sessions, useWatched(connection.values));

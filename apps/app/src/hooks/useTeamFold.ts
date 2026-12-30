import { useState } from 'react';

import type { OpenTeams } from '../page/open-teams.ts';
import { useWatched } from './useWatched.ts';

// Whether the team below a session is unfolded: as this device keeps it, and whenever one of the team
// is opened, so that it is seen. `opened`: that one, if it is in this team.
export const useTeamFold = (
  teams: OpenTeams,
  session: string,
  opened: string | undefined,
): { isOpen: boolean; toggle: () => void } => {
  const isKept = useWatched(teams).has(session);
  // The one that was open when it was folded all the same.
  const [foldedAt, setFoldedAt] = useState<string>();
  if (foldedAt !== undefined && foldedAt !== opened) setFoldedAt(undefined);
  const isOpen = opened === undefined ? isKept : foldedAt !== opened;
  return {
    isOpen,
    toggle: () => {
      setFoldedAt(isOpen ? opened : undefined);
      teams.set(session, !isOpen);
    },
  };
};

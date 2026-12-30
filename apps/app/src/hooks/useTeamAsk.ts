import type { SessionRow } from '@flux/protocol';

import type { TeamAsk } from '../list/closing-team.ts';
import { openUnder } from '../list/open-under.ts';
import { titleText } from '../list/title-text.ts';
import { whatBecomes } from '../list/what-becomes.ts';
import type { AppParts } from '../page/app-parts.ts';
import { valuesNow } from '../page/values-now.ts';
import { useWatched } from './useWatched.ts';

interface Named {
  session: string;
  title: string;
  becomes: string;
}

export interface TeamAsked {
  ask: TeamAsk;
  lead: Named;
  builders: readonly Named[];
  // Whether a box can be reached.
  isUp: boolean;
}

// What is asked before a Lead is closed with its Builders, with these as they are now.
export const useTeamAsk = ({
  places,
  connection,
  clock,
}: Pick<AppParts, 'places' | 'connection' | 'clock'>): TeamAsked | undefined => {
  const ask = useWatched(places.asked);
  const { sessions } = useWatched(connection.sessions);
  const { values } = useWatched(connection.values);
  const { boxes } = useWatched(connection.boxes);
  const isUp = useWatched(connection).state === 'ready';
  const now = useWatched(clock);
  const lead = sessions.find(({ session }) => session === ask?.lead);
  if (ask === null || ask.isHidden === true || lead === undefined) return undefined;
  const removesMerged = valuesNow.setting(values, 'remove-merged-worktrees') === true;
  const name = (row: SessionRow): Named => ({
    session: row.session,
    title: titleText(row.title),
    becomes: whatBecomes(ask.how, row, {
      now,
      removesMerged,
      isAsleep: boxes.some(({ box, awake }) => box === row.owner && !awake),
    }),
  });
  return {
    ask,
    isUp,
    lead: name(lead),
    builders: openUnder.under(sessions, lead.session).map((row) => name(row)),
  };
};

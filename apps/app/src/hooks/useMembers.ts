import type { Member, Membership, Question, Removed } from '../connection/seam.ts';
import type { Value } from '../connection/value-list.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface MembersView {
  // Missing with a pretend box, which has none.
  members: readonly Member[] | undefined;
  membership: Membership | undefined;
  removed: readonly Removed[];
  values: readonly Value[];
  // The box that this app is connected to, while it is.
  inReach: string | undefined;
  // Boxes say of each other that they were removed, and the operator has not said who is.
  isDisputed: boolean;
  now: number;
}

const nothing = (): undefined => undefined;
const noMembers: Watched<undefined> = { now: nothing, watch: () => nothing };
const noQuestions: Watched<readonly Question[]> = watched<readonly Question[]>([]);
const noneRemoved: Watched<readonly Removed[]> = watched<readonly Removed[]>([]);

// Who is in the network, as the pages for boxes and devices show it.
export const useMembers = ({
  connection,
  clock,
  questions,
}: Pick<AppParts, 'connection' | 'clock' | 'questions'>): MembersView => {
  const { membership } = connection;
  const members = useWatched<readonly Member[] | undefined>(connection.members ?? noMembers);
  const removed = useWatched(membership?.removed ?? noneRemoved);
  const { values } = useWatched(connection.values);
  const line = useWatched(connection);
  const now = useWatched(clock);
  const isDisputed = useWatched(questions ?? noQuestions).some(({ is }) => is === 'named');
  const inReach = line.state === 'ready' ? line.box : undefined;
  return { members, membership, removed, values, inReach, isDisputed, now };
};

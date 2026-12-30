import type { ReactElement } from 'react';

import { pullRequests } from '../details/pull-requests.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { PullRequests } from './PullRequests.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'clock'>;
  found: FoundSession;
}

// The line with the pull requests of a session. One that works in no repo has no such line.
export const SessionPullRequests = ({ parts, found: { row } }: Props): ReactElement | null => {
  const now = useWatched(parts.clock);
  const { boxes } = useWatched(parts.connection.boxes);
  const all = row.state?.pullRequests ?? [];
  if (all.length === 0 && !row.state?.repo) return null;
  const its = boxes.find(({ box }) => box === row.owner);
  const { place, at } = row.place ?? {};
  const settled = place === 'settled' ? (at ?? undefined) : undefined;
  const from = { now, isAwake: its?.awake, last: its?.last, settled };
  return (
    <div>
      <dt>{all.length > 1 ? 'Pull requests' : 'Pull request'}</dt>
      <dd>{all.length === 0 ? 'None yet' : <PullRequests all={pullRequests(all, from)} />}</dd>
    </div>
  );
};

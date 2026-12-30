import type { PullRequest } from '@flux/protocol';

// The state of a session goes to every device again with each change of it, so it has an end.
const most = 50;

// Of those that a session has. The oldest go, those first that are not open any more, then those that it
// does not wait for: nothing is lost with them that is looked at.
export const latestRequests = (all: readonly PullRequest[]): readonly PullRequest[] => {
  if (all.length <= most) return all;
  const first = [
    all.findIndex(({ state }) => state !== 'open'),
    all.findIndex(({ waits }) => !waits),
  ].find((at) => at >= 0);
  return latestRequests(all.toSpliced(first ?? 0, 1));
};

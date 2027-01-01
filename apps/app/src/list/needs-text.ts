import { groupOf } from './group-of.ts';
import type { Inbox } from './inbox.ts';
import { teamOf } from './team-of.ts';

// Said below "Needs you" while no session is shown there.
export const needsText = (inbox: Inbox): string => {
  const all = Object.values(inbox).flat();
  // Only the open one, and only for as long as the operator presses or types in the list.
  if (all.some(({ standing }) => groupOf(standing) === 'needs')) {
    return 'The open session comes here in a moment.';
  }
  const many = all.flatMap((one) => teamOf(one)).filter(({ needsYou }) => needsYou).length;
  return many === 0
    ? 'Nothing needs you.'
    : `${many} in a team ${many === 1 ? 'needs' : 'need'} you, below.`;
};

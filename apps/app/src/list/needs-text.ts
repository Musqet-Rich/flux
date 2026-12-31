import { countGroups } from './count-groups.ts';
import type { Inbox } from './inbox.ts';
import { teamOf } from './team-of.ts';

// Said below "Needs you" while no session is shown there. It goes by the number beside that title,
// so that the two never say different things.
export const needsText = (inbox: Inbox): string => {
  const members = Object.values(inbox)
    .flat()
    .flatMap((one) => teamOf(one));
  const many = members.filter(({ needsYou }) => needsYou).length;
  const inTeams = `${many} in a team ${many === 1 ? 'needs' : 'need'} you`;
  // Only the open one can be counted there and shown elsewhere, as it keeps its place.
  if (countGroups(inbox).needs > 0) {
    return `It is the open session, below.${many === 0 ? '' : ` ${inTeams} too.`}`;
  }
  return many === 0 ? 'Nothing needs you.' : `${inTeams}, below.`;
};

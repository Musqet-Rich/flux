import type { GroupName } from './group-of.ts';
import { groupOf } from './group-of.ts';
import type { Inbox } from './inbox.ts';

// How many belong in each group. The session that is open may be shown in another one for now, and
// counts where it really stands.
export const countGroups = (inbox: Inbox): Readonly<Record<GroupName, number>> => {
  const all = Object.values(inbox).flat();
  const count = (name: GroupName): number =>
    all.filter(({ standing }) => groupOf(standing) === name).length;
  return {
    needs: count('needs'),
    working: count('working'),
    snoozed: count('snoozed'),
    settled: count('settled'),
  };
};

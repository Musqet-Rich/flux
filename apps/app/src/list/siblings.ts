import type { Inbox, InboxItem } from './inbox.ts';

// The rows among which one can be moved, in their order, with itself: of its group, and those that
// ask something apart from those that are done. None for one that cannot be moved: in a team, put
// away, or the Director.
export const siblings = ({ needs, working }: Inbox, session: string): readonly InboxItem[] => {
  const group = [needs, working].find((all) => all.some(({ row }) => row.session === session));
  const own = group?.find(({ row }) => row.session === session);
  if (group === undefined || own?.canPutAway !== true) return [];
  return group.filter(({ isDone }) => isDone === own.isDone);
};

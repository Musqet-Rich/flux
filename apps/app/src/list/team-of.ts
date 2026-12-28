import type { InboxItem } from './inbox.ts';

// Everyone below a session, at any depth.
export const teamOf = ({ team }: InboxItem): readonly InboxItem[] =>
  team.flatMap((one) => [one, ...teamOf(one)]);

import type { Members } from '../members/members.ts';
import type { Member } from '../members/standings.ts';

const newestFirst = (one: Member, other: Member): number => other.heard - one.heard;

// Those that are not removed, the newest first (3-security, 3.3).
export const presentMembers = (members: Members): Member[] =>
  members
    .all()
    .filter(({ standing }) => standing !== 'removed')
    .toSorted(newestFirst);

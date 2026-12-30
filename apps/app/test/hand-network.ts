// The members of a network, changed by hand, for a page in a document. Not a test itself.
import type { Member, Membership, Removal, Removed } from '../src/connection/seam.ts';
import type { Watchable } from '../src/connection/watched.ts';
import { watched } from '../src/connection/watched.ts';
import { box } from './hand-line.ts';

const idOf = (name: string): string => name.padEnd(22, '-');

export const people = {
  workshop: box,
  harbour: idOf('harbour'),
  phone: idOf('phone'),
  tablet: idOf('tablet'),
} as const;

export const member = (id: string, more: Partial<Member> = {}): Member => ({
  id,
  type: 'app',
  through: box,
  time: 1000,
  ...more,
});

// Two full boxes, the phone in hand and a tablet that came in through the second box.
export const four: readonly Member[] = [
  member(people.workshop, { type: 'full', name: 'Workshop' }),
  member(people.harbour, { type: 'full', name: 'Harbour', heard: 2000 }),
  member(people.phone, { name: 'My phone', heard: 3000 }),
  member(people.tablet, { name: 'Tablet', through: people.harbour, heard: 4000 }),
];

export interface HandNetwork {
  members: Watchable<readonly Member[]>;
  membership: Membership;
  removed: Watchable<readonly Removed[]>;
  removals: Removal[];
}

export const handNetwork = (first: readonly Member[] = four): HandNetwork => {
  const members = watched(first);
  const removed = watched<readonly Removed[]>([]);
  const removals: Removal[] = [];
  const remove = (removal: Removal): void => {
    removals.push(removal);
    const gone = members.now().filter(({ id }) => removal.members.includes(id));
    members.set(members.now().filter(({ id }) => !removal.members.includes(id)));
    removed.set([...removed.now(), ...gone.map((one) => ({ member: one, isKnown: false }))]);
  };
  return { members, removed, removals, membership: { self: people.phone, removed, remove } };
};

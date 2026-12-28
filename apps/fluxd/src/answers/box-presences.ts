import type { BoxPresence } from '@flux/protocol';

import type { Members } from '../members/members.ts';

// The boxes of the network, and which can be reached from here. Boxes do not talk to each other
// yet, so only this one is.
export const boxPresences = (members: Members, self: string, now: number): BoxPresence[] =>
  members
    .all()
    .filter(({ type, standing }) => type !== 'app' && standing === 'served')
    .map(({ id }) =>
      id === self ? { box: id, awake: true, last: now } : { box: id, awake: false },
    );

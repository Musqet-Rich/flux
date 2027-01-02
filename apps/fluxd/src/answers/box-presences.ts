import type { BoxPresence } from '@flux/protocol';

import type { BoxesAwake } from '../connection/boxes-awake.ts';
import type { Members } from '../members/members.ts';

// The boxes of the network, and which can be reached from here.
export const boxPresences = (
  members: Pick<Members, 'all'>,
  { self, now, others }: { self: string; now: number; others: Pick<BoxesAwake, 'of'> },
): BoxPresence[] =>
  members
    .all()
    .filter(({ type, standing }) => type !== 'app' && standing === 'served')
    .map(({ id }) => {
      if (id === self) return { box: id, awake: true, last: now };
      const { awake = false, last, version, features } = others.of(id) ?? {};
      return { box: id, awake, last, version, features };
    });

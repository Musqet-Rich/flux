import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Members } from '../members/members.ts';

// Where a request with `to` belongs (2-messages-versions, 2.3): at this box, at one that cannot be
// reached, or nowhere.
export const whereIs = (
  { self, store, members }: { self: string; store: LogStore; members: Members },
  to: string | undefined,
): 'here' | 'away' | 'nowhere' => {
  if (to === undefined) return 'here';
  let box = to;
  if (ids.isSession(to)) {
    if (store.values('session.created', to).length === 0) return 'nowhere';
    box = store.values('session.owner', to)[0]?.body.box ?? ids.boxOf(to);
  }
  if (box === self) return 'here';
  const isBox = members.all().some(({ id, type }) => id === box && type !== 'app');
  return isBox && members.standing(box) === 'served' ? 'away' : 'nowhere';
};

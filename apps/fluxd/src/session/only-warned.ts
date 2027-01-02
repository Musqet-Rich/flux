import { fluxItem } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

// Whether all of these messages only warned of an update, so that nobody asked anything with them. Also if
// there are none.
export const onlyWarned = (
  store: Pick<LogStore, 'queueItem'>,
  session: string,
  read: readonly string[],
): boolean =>
  read.every((id) => {
    const item = store.queueItem(session, id)?.body;
    return item !== undefined && fluxItem.isOfUpdate(item);
  });

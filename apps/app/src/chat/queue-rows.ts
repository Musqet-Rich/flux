import type { QueueItem } from '@flux/protocol';

import type { Edit } from './edits.ts';

export interface QueueRow {
  id: string;
  // Missing if it does not wait any more and is only still being changed.
  item: QueueItem | undefined;
  edit: Edit | undefined;
}

// What waits, in the order of the box, and then the changes to messages that are gone from there.
export const queueRows = (
  queue: readonly QueueItem[],
  edits: readonly Edit[],
  session: string,
): readonly QueueRow[] => {
  const own = edits.filter((one) => one.session === session);
  return [
    ...queue.map((item) => ({
      id: item.id,
      item,
      edit: own.find(({ id }) => id === item.id),
    })),
    ...own
      .filter(({ id }) => queue.every((item) => item.id !== id))
      .map((edit) => ({ id: edit.id, item: undefined, edit })),
  ];
};

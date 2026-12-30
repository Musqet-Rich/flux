import type { KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

// The key of what the queue says of a message that an agent was given.
export const itemKey = (one: Extract<KnownEntry, { kind: 'msg.user' }>): string => {
  const { id, from } = one.body;
  const item: KnownEntry = {
    ...one,
    kind: 'queue',
    body: { id, from, mode: 'queue', status: 'given' },
  };
  return entryKinds.valueKey(item) ?? '';
};

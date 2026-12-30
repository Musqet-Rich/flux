import type { Entry } from '@flux/protocol';
import { entryKinds, stamps } from '@flux/protocol';

import { unsureMessages } from './unsure-messages.ts';

// `given`: the agent has it, and no turn has ended that says it was read. `read`: only the newest
// of the operator's that was. `unsure`: the agent went, and may not have read it. `queued`: it is
// not with the agent any more, but waits again, is held, or was taken out.
export type Fate = 'given' | 'read' | 'unsure' | 'queued' | undefined;

// Those that came back to the queue after the agent had them, as at a Stop (4-session-life, 3.4).
// By the version in force of each, which may not be the last to arrive.
const backInQueue = (entries: readonly Entry[]): ReadonlySet<string> => {
  const newest = new Map<string, { entry: Entry; isGiven: boolean }>();
  for (const entry of entries) {
    if (!entryKinds.understands(entry) || entry.kind !== 'queue') continue;
    const { id, status } = entry.body;
    const before = newest.get(id);
    if (before !== undefined && stamps.byForce(entry, before.entry) <= 0) continue;
    newest.set(id, { entry, isGiven: status === 'given' });
  }
  return new Set([...newest].filter(([, { isGiven }]) => !isGiven).map(([id]) => id));
};

const readMessages = (entries: readonly Entry[]): ReadonlySet<string> =>
  new Set(
    entries.flatMap((one) =>
      entryKinds.understands(one) && one.kind === 'turn.ended' ? one.body.read : [],
    ),
  );

// What is known of each message that an agent was given, as its box says it and no more.
export const messageFates = (entries: readonly Entry[]): ((id: string) => Fate) => {
  const [queued, unsure, read] = [
    backInQueue(entries),
    unsureMessages(entries),
    readMessages(entries),
  ];
  const own = entries.flatMap((one) =>
    entryKinds.understands(one) && one.kind === 'msg.user' && one.body.from === 'operator'
      ? [one.body.id]
      : [],
  );
  const lastRead = own.findLast((id) => read.has(id) && !queued.has(id));
  const given = new Set(own.filter((id) => !read.has(id)));
  return (id) => {
    if (queued.has(id)) return 'queued';
    if (unsure.has(id)) return 'unsure';
    if (id === lastRead) return 'read';
    return given.has(id) ? 'given' : undefined;
  };
};

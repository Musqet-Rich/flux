import type { QueueItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';
import { turnEntries } from './turn-entries.ts';

// Orders that are only to be known start no turn, so in a session that nobody writes to they would
// pile up, and be old news once somebody does (6-director, 3.2).
const most = 20;
const longest = 24 * 60 * 60_000;

interface Picked {
  // Those that the agent gets with its next message, the oldest first.
  readonly due: readonly QueueItem[];
  // Too old, or more than it is to get.
  readonly old: readonly QueueItem[];
}

const pick = (log: SessionLog, keep = most): Picked => {
  const all = log.toKnow();
  const since = log.now() - longest;
  const due = all.filter(({ id }) => log.sentAt(id) >= since).slice(-keep);
  return { due, old: all.filter((one) => !due.includes(one)) };
};

// What is written when one comes. Nothing else of the session changes: what is held stays held.
const arrives = (log: SessionLog, item: QueueItem): Draft[] => [
  ...pick(log, most - 1).old.map((one) => turnEntries.drop(log, one)),
  log.entry('queue', item),
];

export const toKnow = { pick, arrives };

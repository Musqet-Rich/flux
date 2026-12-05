import { guards } from '@flux/protocol';

import type { EntryState, InboxEntry } from './inbox-entry.ts';

// An `inbox` row (open-database.ts) as an entry.

const states: readonly EntryState[] = [
  'queued',
  'in_flight',
  'delivered',
  'escalated',
  'superseded',
  'dropped',
];

const stateOf = (value: unknown): EntryState => states.find((s) => s === value) ?? 'queued';

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const integer = (value: unknown): number | null => (typeof value === 'number' ? value : null);

const progressOf = (value: unknown): InboxEntry['progress'] => {
  if (value === 1) return 'waiting';
  return value === 2 ? 'due' : null;
};

const ids = (value: unknown): string[] => {
  if (typeof value !== 'string') return [];
  const parsed: unknown = JSON.parse(value);
  return guards.isArrayOf(parsed, guards.isString) ? parsed : [];
};

export const inboxRow = (row: Record<string, unknown>): InboxEntry => ({
  id: String(row['id']),
  manager: String(row['manager']),
  child: String(row['child']),
  kind: String(row['kind']),
  waking: row['waking'] === 1,
  text: String(row['text']),
  replySeq: integer(row['reply_seq']),
  askId: text(row['ask_id']),
  operator: text(row['operator']),
  also: ids(row['also']),
  // Bit 1 is the flag; bit 2 marks it stale while in flight (create-inbox-store.ts `unidle`).
  idle: (Number(row['idle'] ?? 0) & 1) === 1,
  stale: (Number(row['idle'] ?? 0) & 2) === 2,
  idleWoke: (Number(row['idle'] ?? 0) & 4) === 4,
  batch: integer(row['batch']),
  progress: progressOf(row['progress']),
  operatorPushed: row['operator_pushed'] === 1,
  stuckExempt: row['stuck_exempt'] === 1,
  state: stateOf(row['state']),
  history: String(row['history']),
  supersedes: ids(row['supersedes']),
  wakeSeq: integer(row['wake_seq']),
  failures: Number(row['failures']),
  arrivedAt: String(row['arrived_at']),
  createdAt: String(row['created_at']),
  updatedAt: String(row['updated_at']),
});

import type { DatabaseSync } from 'node:sqlite';

import type { EventLog } from '../src/create-event-log.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { openDatabase } from '../src/open-database.ts';
import type { InboxStore } from '../src/routing/create-inbox-store.ts';
import { createInboxStore } from '../src/routing/create-inbox-store.ts';
import type { InboxEntry, NewEntry } from '../src/routing/inbox-entry.ts';

// The inbox store over a real database (a file at `path`, or in memory) with a `chain` manager `m`,
// a plain session `p` and a child `c`, a clock that moves a minute per entry, and a log for the
// `routed` and `wake` events. `existing` skips creating the sessions, for a reopened file.

const session = (id: string, chain: boolean) => ({
  session: id,
  title: id,
  repo: '/repos/app',
  worktree: `/repos/app/.flux/${id}`,
  branch: `flux/${id}`,
  base: 'abc123',
  harness: 'claude' as const,
  ...(chain ? { manager: true, chain: true } : {}),
});

const allStates = [
  'queued',
  'in_flight',
  'delivered',
  'escalated',
  'superseded',
  'dropped',
] as const;

const seeded = [
  ['m', true],
  ['p', false],
  ['c', false],
] as const;

export interface InboxHarness {
  db: DatabaseSync;
  log: EventLog;
  inbox: InboxStore;
  add: (entry: Partial<NewEntry> & { id: string; kind: string }) => InboxEntry | null;
  // Starts a wake on `m`, appending its `wake` event.
  start: (ids: string[]) => InboxEntry[];
  states: () => Record<string, string>;
  entry: (id: string) => InboxEntry | undefined;
  routed: (stored: InboxEntry) => void;
}

export const inboxHarness = (path = ':memory:', existing = false): InboxHarness => {
  const db = openDatabase(path);
  const clock = { t: 0 };
  const now = (): Date => new Date(Date.UTC(2026, 11, 4, 10) + clock.t);
  const log = createEventLog({ db, now });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq, now });
  for (const [id, chain] of existing ? [] : seeded) sessions.create(session(id, chain));
  const inbox = createInboxStore(db, now);
  const routed = (stored: InboxEntry): void => {
    const { manager, id, kind, waking } = stored;
    log.append(stored.child, {
      type: 'routed',
      payload: { target: manager, entryId: id, kind, waking },
    });
  };
  const add = (entry: Partial<NewEntry> & { id: string; kind: string }): InboxEntry | null => {
    clock.t += 60_000;
    return inbox.add({ manager: 'm', child: 'c', waking: false, text: 'x', ...entry }, routed);
  };
  const wake = (moved: InboxEntry[]): number =>
    log.append('m', {
      type: 'wake',
      payload: { entries: moved.map((e) => e.id), superseded: moved.flatMap((e) => e.supersedes) },
    }).seq;
  const start = (ids: string[]): InboxEntry[] => inbox.start('m', ids, wake);
  const states = (): Record<string, string> =>
    Object.fromEntries(inbox.entries('m', allStates).map((e) => [e.id, e.state]));
  const entry = (id: string): InboxEntry | undefined =>
    inbox.entries('m', allStates).find((e) => e.id === id);
  return { db, log, inbox, add, start, states, entry, routed };
};

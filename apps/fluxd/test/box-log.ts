import type { EntryBodies, EntryKind, QueueItem } from '@flux/protocol';
import { join } from 'node:path';

import type { LogStore } from '../src/log/log-store.ts';
import { logStore } from '../src/log/log-store.ts';
import { entriesIn, ofKind } from './entries-in.ts';

export const BOX = 'this-box'.padEnd(22, '_');
export const APP = 'an-app'.padEnd(22, '_');

export interface BoxLog {
  readonly store: LogStore;
  // What waits or is held in a session, in the order it will run.
  readonly queue: (session: string) => QueueItem[];
  // The bodies of all entries of a kind, oldest first.
  readonly bodies: <K extends EntryKind>(kind: K, session?: string) => EntryBodies[K][];
  // The kinds of all entries of a session, in order.
  readonly written: (session: string) => string[];
  readonly result: (id: string) => EntryBodies['command.result'] | undefined;
  readonly state: (session: string) => EntryBodies['session.state'] | undefined;
}

// The real log of a box, in this folder, and what a test asks of it.
export const boxLog = (folder: string, now: () => number): BoxLog => {
  const file = join(folder, 'log.db');
  const store = logStore({ file, box: BOX, version: '3.0.0', isFull: () => true, now });
  const bodies = <K extends EntryKind>(kind: K, session?: string): EntryBodies[K][] =>
    ofKind(entriesIn(file), kind)
      .filter((one) => session === undefined || one.session === session)
      .map((one) => one.body as EntryBodies[K]);
  return {
    store,
    queue: (session) => store.queue(session).map(({ body }) => body),
    bodies,
    written: (session) =>
      entriesIn(file)
        .filter((one) => one.session === session)
        .map(({ kind }) => kind),
    result: (id) => bodies('command.result').find((one) => one.id === id),
    state: (session) => store.values('session.state', session)[0]?.body,
  };
};

import type { FluxItem } from '@flux/protocol';

import type { Draft, LogStore } from '../log/log-store.ts';
import type { SessionLog } from '../session/session-log.ts';
import { whoStopped } from '../team/who-stopped.ts';

const untilSomebodySays = new Set<unknown>(['away', 'held', 'cut']);

// Whether the session waits for somebody's word before anything goes on: it was stopped, or its person was
// asked. That lets go of this as of all else that is held.
const isHeld = (store: LogStore, log: SessionLog): boolean => {
  const { run, why } = log.state() ?? {};
  return (
    whoStopped(store, log.session)?.did === 'stopped' ||
    log.queue().some(({ status }) => status === 'held') ||
    (run === 'needs_you' && untilSomebodySays.has(why))
  );
};

// What became of a pull request, as a message that waits for its turn. It never interrupts one.
export const newsItem = (
  store: LogStore,
  log: SessionLog,
  { id, text }: { readonly id: string; readonly text: string },
): Draft =>
  log.entry('queue', {
    id,
    from: 'flux',
    what: 'pull_request' satisfies FluxItem,
    mode: 'queue',
    status: isHeld(store, log) ? 'held' : 'waiting',
    turn: null,
    reports: null,
    message: { text },
  });

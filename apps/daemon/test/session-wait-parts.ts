import { lastReport } from '../src/attention/last-report.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createHeldStore } from '../src/create-held-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { openDatabase } from '../src/open-database.ts';

// The real parts session-wait-rig.ts stands on: the stores a wait reads, with `mgr`, a manager
// that opened `kid`, which is running.

const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

const stores = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...row, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...row, session: 'kid', worktree: '/w/kid', opener: 'mgr' });
  sessions.setState('kid', 'running');
  return { db, log, sessions, held: createHeldStore(db), lastReports: lastReport.store(db) };
};

export const sessionWaitParts = { stores };

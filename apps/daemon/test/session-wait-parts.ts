import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { lastReport } from '../src/attention/last-report.ts';
import type { ControlSocketOptions } from '../src/create-control-socket.ts';
import { createControlSocket } from '../src/create-control-socket.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createHeldStore } from '../src/create-held-store.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { openDatabase } from '../src/open-database.ts';

// The real parts session-wait-rig.ts stands on: the stores a wait reads, with `mgr`, a manager
// that opened `kid`, which is running; and a real control socket in front of a handler.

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

// `started` resolves with the first request's answer and its connection's signal.
const socket = async (handle: ControlSocketOptions['handle']) => {
  const path = join(await mkdtemp(join(tmpdir(), 'flux-wait-')), 'control.sock');
  const begun = Promise.withResolvers<{ answer: Promise<unknown>; signal: AbortSignal }>();
  const served = createControlSocket({
    path,
    handle: (request, signal) => {
      const answer = handle(request, signal);
      begun.resolve({ answer, signal });
      return answer;
    },
  });
  await served.listen();
  return { path, socket: served, started: begun.promise };
};

export const sessionWaitParts = { stores, socket };

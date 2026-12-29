import { setTimeout as delay } from 'node:timers/promises';

import { errorCode } from '../error-code.ts';
import { LeftoversError } from './leftovers-error.ts';
import { type ProcessRow, processTable } from './process-table.ts';

// In the environment of every agent, and so of all that it starts. V2 has another name for it, so
// neither ends what the other started.
const marker = 'FLUXD_SESSION';

const nameOf = ({ pid, born }: ProcessRow): string => `${String(pid)} ${born}`;

// This program and all it was started by: somebody may have typed `fluxd` in a session.
const ownLine = (rows: readonly ProcessRow[], self: number): Set<number> => {
  const parents = new Map(rows.map(({ pid, parent }) => [pid, parent]));
  const line = new Set<number>();
  for (let at: number | undefined = self; at !== undefined && !line.has(at); at = parents.get(at)) {
    line.add(at);
  }
  return line;
};

// An agent can open an app, such as a browser, and that hands its mark on. The app is the person's
// from then on, with all that runs in it.
const openedApps = (
  rows: readonly ProcessRow[],
  children: ReadonlyMap<number, readonly ProcessRow[]>,
  own: ReadonlySet<number>,
): Set<number> => {
  const spared = new Set<number>();
  const add = ({ pid }: ProcessRow): void => {
    if (spared.has(pid)) return;
    spared.add(pid);
    for (const child of children.get(pid) ?? []) add(child);
  };
  // If fluxd itself runs in one, so do its agents.
  for (const row of rows) if (row.app !== undefined && !own.has(row.pid)) add(row);
  return spared;
};

// What this session has started: all with its mark, and what those started that shows no mark.
const of = (session: string, rows: readonly ProcessRow[], self = process.pid): ProcessRow[] => {
  const own = ownLine(rows, self);
  const children = Map.groupBy(rows, ({ parent }) => parent);
  const apps = openedApps(rows, children, own);
  const found = new Map<number, ProcessRow>();
  const add = (row: ProcessRow): void => {
    if (own.has(row.pid) || apps.has(row.pid) || found.has(row.pid)) return;
    found.set(row.pid, row);
    for (const child of children.get(row.pid) ?? []) if (child.mark === undefined) add(child);
  };
  for (const row of rows) if (row.mark === session) add(row);
  return [...found.values()];
};

const tell = ({ pid }: ProcessRow, signal: NodeJS.Signals): void => {
  try {
    process.kill(pid, signal);
  } catch (error) {
    // It ended meanwhile.
    if (errorCode(error) !== 'ESRCH') throw error;
  }
};

const readTable = async (): Promise<ProcessRow[]> => {
  try {
    return await processTable.read(marker);
  } catch (error) {
    if (error instanceof LeftoversError) throw error;
    // Its text can hold what other programs were started with.
    throw new LeftoversError(errorCode(error) ?? 'the list of processes could not be read');
  }
};

// Ends all that a session has started and that still runs, also if its agent is gone or the fluxd
// that ran it (4-session-life, 3.2). First each is asked to, so that an agent can put its things
// in order. Resolves once all are gone, and rejects with LeftoversError if they do not go.
const end = async (session: string, killAfterMs = 5000): Promise<void> => {
  const asked = new Map<string, ProcessRow>();
  const begun = Date.now();
  let killedAt = Infinity;
  const round = async (): Promise<void> => {
    const rows = await readTable();
    // What one of them had started shows no mark, and no parent either once that is gone.
    const still = rows.filter((row) => asked.has(nameOf(row)));
    const found = of(session, rows).filter((row) => !asked.has(nameOf(row)));
    if (still.length + found.length === 0) return;
    const now = Date.now();
    // Not before it was killed, however long nobody looked: the computer may have slept.
    if (now - killedAt > killAfterMs) throw new LeftoversError('it does not end');
    try {
      // By then new ones too, as a program may answer each request by starting another in its place.
      const isLate = now - begun > killAfterMs && asked.size > 0;
      for (const row of found) tell(row, isLate ? 'SIGKILL' : 'SIGTERM');
      if (isLate) {
        for (const row of still) tell(row, 'SIGKILL');
        killedAt = Math.min(killedAt, now);
      }
    } catch (error) {
      throw new LeftoversError(errorCode(error) ?? 'unknown');
    }
    for (const row of found) asked.set(nameOf(row), row);
    await delay(100);
    await round();
  };
  await round();
};

// What an agent is started with, so that all it starts is found again and no app that it opens.
const environment = (session: string): Record<string, string> => ({
  [marker]: session,
  // What fluxd has itself may be that of an app.
  [processTable.serviceName]: '0',
});

export const leftovers = { marker, environment, of, end };

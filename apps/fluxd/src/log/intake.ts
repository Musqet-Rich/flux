import { intakeTable } from './intake-table.ts';
import type { LogFile } from './log-file.ts';
import type { LogStore, Over } from './log-store.ts';

// How much a limited member has brought today (3-security, 3.5). By the clock of this box, and nothing the
// member says plays a part. It stands beside the entries and does not follow from them, so it is no table of
// `fact-tables.ts`.

export interface Intake {
  // Whether this may be stored as well, and if so it is counted. To be called in the step that stores it.
  admits: (box: string, size: number, isNewLog: boolean) => boolean;
  overToday: LogStore['overToday'];
}

const mostLogs = 50;
const mostBytes = 100_000_000;
const day = 24 * 60 * 60 * 1000;

// Above a limit if something was refused for it: then that is counted once as well, and nothing after it.
interface Count {
  logs: number;
  bytes: number;
}

const overOf = ({ logs, bytes }: Count): Over | undefined => {
  if (bytes > mostBytes) return 'bytes';
  return logs > mostLogs ? 'logs' : undefined;
};

const read = ({ db, sql }: LogFile, box: string, today: number): Count => {
  if (!intakeTable.isThere(db)) return { logs: 0, bytes: 0 };
  // Any other day than the one that stands there begins at nothing, also an earlier one: a clock that was
  // far ahead for a while must not keep a member out until then.
  const row = sql('SELECT logs, bytes FROM intake WHERE box = ? AND day = ?').get(box, today);
  return { logs: Number(row?.['logs'] ?? 0), bytes: Number(row?.['bytes'] ?? 0) };
};

const write = (file: LogFile, box: string, today: number, { logs, bytes }: Count): void => {
  const { db, sql } = file;
  intakeTable.make(db);
  const { changes } = sql('UPDATE intake SET day = ?, logs = ?, bytes = ? WHERE box = ?').run(
    today,
    logs,
    bytes,
    box,
  );
  if (Number(changes) > 0) return;
  sql('INSERT INTO intake (box, day, logs, bytes) VALUES (?, ?, ?, ?)').run(
    box,
    today,
    logs,
    bytes,
  );
};

export const intake = (file: LogFile, now: () => number): Intake => {
  // In UTC.
  const today = (): number => Math.floor(now() / day);
  return {
    admits: (box, size, isNewLog) => {
      const at = today();
      const { logs, bytes } = read(file, box, at);
      const over = overOf({ logs, bytes });
      if (over === 'bytes' || (over === 'logs' && isNewLog)) return false;
      if (bytes + size > mostBytes) {
        write(file, box, at, { logs, bytes: bytes + size });
        return false;
      }
      const withIt = isNewLog ? logs + 1 : logs;
      const isIn = withIt <= mostLogs || !isNewLog;
      write(file, box, at, { logs: withIt, bytes: isIn ? bytes + size : bytes });
      return isIn;
    },
    overToday: (box) => overOf(read(file, box, today())),
  };
};

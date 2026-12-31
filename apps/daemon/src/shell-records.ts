import { guards } from '@flux/protocol';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { PsRow, PsSample } from './processes/ps-table.ts';
import { psTable } from './processes/ps-table.ts';

// What the command runner (ADR 0026 § 6) keeps on disk about a running command, so that one a
// killed daemon left behind is ended at the next start. A file per run, there only while it runs,
// holds the pid and the times just before and after the spawn. A pid can be used again, so a
// process is ended only when it is proved to be the command:
//   - it has the pid, leads its own group as every run does, and started between those times (on
//     Linux `ps` often gives a start a second early, so there it is mostly the next one), or
//   - its group is that pid's and it carries the run's id in its environment (`marker`), which
//     finds what a command left when its shell is gone. macOS does not show the environment of
//     Apple's own programs, so one of those left without its shell is not ended.

export interface ShellRecord {
  runId: string;
  pid: number;
  from: number;
  to: number;
}

export interface ShellRecords {
  add: (record: ShellRecord) => void;
  remove: (runId: string) => void;
  // Ends what the last daemon left and drops its records; resolves with the ids of the runs ended.
  endLeft: () => Promise<string[]>;
}

export interface ShellRecordsOptions {
  sample?: () => Promise<PsSample>;
  kill?: (pid: number, signal: 'SIGKILL') => void;
}

const { isRecord, isString } = guards;
const marker = 'FLUX_SHELL_RUN';

// Null for an entry that is no record or cannot be read, so it does not keep the others.
const parse = (file: string): ShellRecord | null => {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!isRecord(value)) return null;
    const { runId, pid, from, to } = value;
    if (!isString(runId) || typeof from !== 'number' || typeof to !== 'number') return null;
    // 0 and 1 as a group would be the daemon's own and every process there is.
    return typeof pid === 'number' && Number.isInteger(pid) && pid > 1
      ? { runId, pid, from, to }
      : null;
  } catch {
    return null;
  }
};

// `ps` gives whole seconds, so the start is held against the second the spawn began in.
const startedWithin = (row: PsRow, record: ShellRecord): boolean => {
  const at = Date.parse(psTable.startedAt(row.lstart));
  return at >= Math.floor(record.from / 1000) * 1000 && at <= record.to;
};

const isLeft = (record: ShellRecord, { rows, markers }: PsSample): boolean => {
  const group = rows.filter((row) => row.pgid === record.pid);
  // The daemon itself, when the command was what started it.
  if (group.some((row) => row.pid === process.pid)) return false;
  return group.some(
    (row) =>
      markers.get(row.pid) === record.runId ||
      (row.pid === record.pid && startedWithin(row, record)),
  );
};

const read = (dir: string): { file: string; record: ShellRecord | null }[] => {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    // No command has run yet.
    return [];
  }
  return names.map((name) => {
    const file = join(dir, name);
    return { file, record: parse(file) };
  });
};

const open = (dataDir: string, options: ShellRecordsOptions = {}): ShellRecords => {
  const dir = join(dataDir, 'shell-runs');
  const sample = options.sample ?? (() => psTable.sample(marker));
  const kill = options.kill ?? ((pid, signal) => process.kill(pid, signal));
  const path = (runId: string): string => join(dir, `${runId}.json`);
  const end = (record: ShellRecord): boolean => {
    try {
      kill(-record.pid, 'SIGKILL');
      return true;
    } catch {
      // It ended by itself meanwhile.
      return false;
    }
  };
  return {
    add: (record) => {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(path(record.runId), JSON.stringify(record), { mode: 0o600 });
    },
    remove: (runId) => {
      rmSync(path(runId), { force: true });
    },
    endLeft: async () => {
      const left = read(dir);
      // The process table is read only when there is something to look for.
      if (left.length === 0) return [];
      const table = await sample();
      const ended = left.flatMap(({ record }) =>
        record !== null && isLeft(record, table) && end(record) ? [record.runId] : [],
      );
      for (const { file } of left) rmSync(file, { recursive: true, force: true });
      return ended;
    },
  };
};

export const shellRecords: { marker: typeof marker; open: typeof open } = { marker, open };

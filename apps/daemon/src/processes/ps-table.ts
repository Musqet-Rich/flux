import { readFile } from 'node:fs/promises';

import { runCommand } from '../run-command.ts';

// The box's process table as the registry reads it (ADR 0063 § 14.1): one `ps` call for every
// process's pid, parent, group, start time and command line, the same flags on macOS and Linux,
// and each process's `FLUX_SESSION`, read from `ps -E` on macOS and `/proc/<pid>/environ` on
// Linux. `ps` runs under the C locale, so the start time's day and month names do not move.

export interface PsRow {
  pid: number;
  ppid: number;
  pgid: number;
  // As `ps` prints it (`Mon Dec 21 05:41:59 2026`), local time to the second: with the pid it
  // names the process, since a reused pid has another.
  lstart: string;
  command: string;
}

// `args` last, so its spaces stay in the one column the parse leaves at the end.
const listingArgs = [
  '-A',
  '-ww',
  '-o',
  'pid=',
  '-o',
  'ppid=',
  '-o',
  'pgid=',
  '-o',
  'lstart=',
  '-o',
  'args=',
];
const environArgs = ['-A', '-ww', '-E', '-o', 'pid=', '-o', 'args='];

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const rowLine =
  /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([A-Z][a-z]{2} ([A-Z][a-z]{2}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4}))\s*(.*)$/u;

const parseRow = (line: string): PsRow | null => {
  const m = rowLine.exec(line);
  if (m === null) return null;
  const [, pid, ppid, pgid, lstart, , , , , , , command] = m;
  return {
    pid: Number(pid),
    ppid: Number(ppid),
    pgid: Number(pgid),
    lstart: lstart ?? '',
    command: command ?? '',
  };
};

// The rows of the listing; a line that does not parse (a header, a blank) is skipped.
const parseListing = (text: string): PsRow[] =>
  text
    .split('\n')
    .map((line) => parseRow(line))
    .filter((row) => row !== null);

// The start time as an ISO instant, read as the box's local time; `ps` gives no zone.
const startedAt = (lstart: string): string => {
  const m = rowLine.exec(`0 0 0 ${lstart}`);
  if (m === null) return '';
  const [, , , , , month = '', day, h, min, s, year] = m;
  const at = new Date(
    Number(year),
    months.indexOf(month),
    Number(day),
    Number(h),
    Number(min),
    Number(s),
  );
  return at.toISOString();
};

// The variable that says which session a process belongs to; a caller may read another
// (shell-records.ts).
const sessionMarker = 'FLUX_SESSION';

// `ps -E` prints the environment after the command line, space-joined. The command the listing
// gave is cut off first, so a command line that names the variable is not taken for it; a
// process whose command line changed between the two calls is skipped. A process whose
// environment `ps` cannot read (an Apple platform binary under System Integrity Protection)
// prints only its command line, so it carries no marker here.
const parseEnviron = (text: string, rows: PsRow[], name = sessionMarker): Map<number, string> => {
  const marker = new RegExp(`(?:^|\\s)${name}=(\\S+)`, 'u');
  const commands = new Map(rows.map((r) => [r.pid, r.command]));
  const markers = new Map<number, string>();
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+) ?(.*)$/u.exec(line);
    const pid = Number(m?.[1]);
    const rest = m?.[2] ?? '';
    const command = commands.get(pid);
    if (command === undefined || !rest.startsWith(command)) continue;
    const value = marker.exec(rest.slice(command.length))?.[1];
    if (value !== undefined) markers.set(pid, value);
  }
  return markers;
};

// Linux keeps each environment NUL-separated in /proc; one that cannot be read (another user's,
// or gone already) carries no marker.
const procMarker = async (pid: number, name: string): Promise<string | undefined> => {
  try {
    const environ = await readFile(`/proc/${pid}/environ`, 'utf8');
    const entry = environ.split('\0').find((e) => e.startsWith(`${name}=`));
    return entry?.slice(name.length + 1);
  } catch {
    return undefined;
  }
};

// The environment is read at each call: this module loads before index.ts has cleaned PATH.
const ps = (args: string[]): Promise<string> =>
  runCommand('ps', args, {
    cwd: '/',
    env: { ...process.env, LC_ALL: 'C' },
    code: 'internal',
    timeoutMs: 10_000,
  });

export interface PsSample {
  rows: PsRow[];
  markers: Map<number, string>;
}

const listing = async (): Promise<PsRow[]> => parseListing(await ps(listingArgs));

const sample = async (
  name = sessionMarker,
  platform: NodeJS.Platform = process.platform,
): Promise<PsSample> => {
  const rows = await listing();
  if (platform === 'darwin') {
    return { rows, markers: parseEnviron(await ps(environArgs), rows, name) };
  }
  const found = await Promise.all(rows.map(async (r) => procMarker(r.pid, name)));
  const markers = new Map<number, string>();
  for (const [i, row] of rows.entries()) {
    const value = found[i];
    if (value !== undefined) markers.set(row.pid, value);
  }
  return { rows, markers };
};

export const psTable: {
  listingArgs: readonly string[];
  environArgs: readonly string[];
  parseListing: typeof parseListing;
  parseEnviron: typeof parseEnviron;
  startedAt: typeof startedAt;
  listing: typeof listing;
  sample: typeof sample;
} = { listingArgs, environArgs, parseListing, parseEnviron, startedAt, listing, sample };

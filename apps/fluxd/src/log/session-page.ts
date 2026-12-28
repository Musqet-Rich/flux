import type { Requests } from '@flux/protocol';
import { stamps } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

type Asked = Requests['session.page']['params'];
type Page = Requests['session.page']['result'];

// A session as the app loads it: its end first, then further back (1-log, 3.3). A page is so many
// messages, all that the chat shows between them, and the values whose version in force was written
// among them. Versions that were replaced are left out. The entries of a page are in the order of
// the session, oldest first.
//
// `behind`: this box holds less than the app has seen, and what it would give has gaps.
// `unknown_place`: there is nothing at `before`, so nothing can be before it.

const pageLength = 50;
// In bytes, of all that a page holds. The newest that fit come, and that is always at least one, as
// an entry is much smaller.
const mostText = 2 * 1_048_576;

const isInForce = `EXISTS (SELECT 1 FROM d_in_force AS v
  WHERE v.key = f.key AND v.log = f.log AND v.seq = f.seq)`;

type Bound = readonly [number, number, string, number];
// Before and after everything there can be: no log has an empty name, and every one is below `~`.
const start: Bound = [0, 0, '', 0];
const end: Bound = [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, '~', 0];

type Stamped = Parameters<typeof stamps.inSession>[0] & { term: number };

const toStamped = (row: Record<string, unknown>): Stamped => ({
  term: Number(row['term']),
  stamp: Number(row['stamp']),
  log: String(row['log']),
  seq: Number(row['seq']),
});

const toBound = (row: Record<string, unknown>): Bound => {
  const { term, stamp, log, seq } = toStamped(row);
  return [term, stamp, log, seq];
};

interface Desk {
  file: LogFile;
  session: string;
  lastOf: (log: string) => number;
}

// The logs this session has entries in. From one to the next by the index, without reading more.
const logsOf = ({ file, session }: Desk): string[] => {
  const next = file.sql('SELECT min(log) AS log FROM d_facts WHERE session = ? AND log > ?');
  const found: string[] = [];
  for (;;) {
    const log = next.get(session, found.at(-1) ?? '')?.['log'];
    if (typeof log !== 'string') return found;
    found.push(log);
  }
};

const heldNow = (desk: Desk): Page['seen'] =>
  Object.fromEntries(logsOf(desk).map((log) => [log, desk.lastOf(log)]));

const sinceSeen = (desk: Desk, seen: Page['seen']): Page => {
  const { file, session } = desk;
  const places = logsOf(desk).map((log): [string, number] => [log, seen[log] ?? 0]);
  const messages = places.map(([log, last]) =>
    Number(
      file
        .sql(
          `SELECT count(*) AS n FROM (SELECT 1 FROM d_facts
           WHERE session = ? AND log = ? AND seq > ? AND message = 1 LIMIT ?)`,
        )
        .get(session, log, last, pageLength + 1)?.['n'],
    ),
  );
  // More than a page: the app drops what it has and loads the end.
  if (messages.reduce((sum, one) => sum + one, 0) > pageLength) {
    return { entries: [], seen, older: true };
  }
  const isNew = `FROM d_facts AS f JOIN entries USING (log, seq)
    WHERE session = ? AND log = ? AND seq > ? AND (chat = 1 OR ${isInForce})`;
  const sizes = places.map(([log, last]) =>
    Number(
      file.sql(`SELECT total(octet_length(text)) AS n ${isNew}`).get(session, log, last)?.['n'],
    ),
  );
  if (sizes.reduce((sum, one) => sum + one, 0) > mostText)
    return { entries: [], seen, older: true };
  const entries = places
    .flatMap(([log, last]) =>
      file.sql(`SELECT term, stamp, log, seq, text ${isNew}`).all(session, log, last),
    )
    .map((row) => ({ at: toStamped(row), text: stored.sound(row).text }))
    .toSorted((a, b) => stamps.inSession(a.at, b.at))
    .map(({ text }) => text);
  return { entries, seen: heldNow(desk), older: false };
};

const range = `f.session = ? AND (f.term, f.stamp, f.log, f.seq) >= (?, ?, ?, ?)
  AND (f.term, f.stamp, f.log, f.seq) < (?, ?, ?, ?)`;

// In two halves, so that each goes by the index.
const placesIn = `SELECT term, stamp, log, seq FROM d_facts AS f WHERE chat = 1 AND ${range}
  UNION ALL
  SELECT term, stamp, log, seq FROM d_facts AS f WHERE chat = 0 AND ${range} AND ${isInForce}`;

// Where the newest entries between two places begin that fit into a page. The size of a text is
// known without reading it.
const fitting = (file: LogFile, session: string, from: Bound, to: Bound): Bound | undefined => {
  const within = [session, ...from, ...to] as const;
  const rows = file.sql(
    `SELECT term, stamp, log, seq, octet_length(text) AS size FROM (${placesIn})
     JOIN entries USING (log, seq) ORDER BY term DESC, stamp DESC, log DESC, seq DESC`,
  );
  let size = 0;
  let first: Bound | undefined;
  for (const row of rows.iterate(...within, ...within)) {
    size += Number(row['size']);
    if (size > mostText) return first;
    first = toBound(row);
  }
  return undefined;
};

const pageBefore = ({ file, session }: Desk, bound: Bound): Omit<Page, 'seen'> => {
  const rows = file
    .sql(
      `SELECT term, stamp, log, seq FROM d_facts
       WHERE session = ? AND message = 1 AND (term, stamp, log, seq) < (?, ?, ?, ?)
       ORDER BY term DESC, stamp DESC, log DESC, seq DESC LIMIT ?`,
    )
    .all(session, ...bound, pageLength + 1);
  const oldest = rows.length > pageLength ? rows.at(-2) : undefined;
  const from = oldest === undefined ? start : toBound(oldest);
  const cut = fitting(file, session, from, bound);
  const within = [session, ...(cut ?? from), ...bound] as const;
  const entries = file
    .sql(
      `SELECT log, seq, text FROM (${placesIn}) JOIN entries USING (log, seq)
       ORDER BY term, stamp, log, seq`,
    )
    .all(...within, ...within);
  return {
    entries: entries.map((row) => stored.sound(row).text),
    older: oldest !== undefined || cut !== undefined,
  };
};

export const sessionPage = (
  file: LogFile,
  lastOf: (log: string) => number,
  queueOf: (session: string) => { text: string }[],
  { session, seen, before, newer = false }: Asked,
): Page | 'behind' | 'unknown_place' => {
  const desk: Desk = { file, session, lastOf };
  if (Object.entries(seen).some(([log, last]) => lastOf(log) < last)) return 'behind';
  if (before === undefined) {
    const page = newer ? sinceSeen(desk, seen) : { ...pageBefore(desk, end), seen: heldNow(desk) };
    // However old they are, as they may lie before the page.
    return { ...page, queue: queueOf(session).map(({ text }) => text) };
  }
  const row = file
    .sql('SELECT term, stamp, log, seq FROM d_facts WHERE log = ? AND seq = ? AND session = ?')
    .get(before.log, before.seq, session);
  if (row === undefined) return 'unknown_place';
  // With an older page the app has seen no more of the new entries than it had before.
  return { ...pageBefore(desk, toBound(row)), seen };
};

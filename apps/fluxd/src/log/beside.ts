import type { CommandName, Entry, FluxItem, KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import { itemKey } from './item-key.ts';
import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

// What the chat of a session needs and no page of it has, as it is about other sessions or about none
// (1-log, 3.3): the reports that its wakes name, and who stopped it or had it go on. An app that is
// connected gets the same live.

type Of<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

// Which commands: those with a stamp from `from` on and below `below`. If the app has seen some of these
// logs, only what it has not seen, or what has a result that it has not seen.
export interface Commands {
  from: number;
  below: number;
  seen: Readonly<Record<string, number>>;
}

export interface Beside {
  texts: string[];
  cut: boolean;
}

// In bytes. It comes on top of the page, so that a page of long messages has it too.
const mostText = 512 * 1024;

const shownNames: ReadonlySet<string> = new Set<CommandName>([
  'session.stop',
  'session.continue',
  'queue.now',
]);

const isOf =
  <K extends KnownEntry['kind']>(kind: K) =>
  (one: KnownEntry): one is Of<K> =>
    one.kind === kind;

const known = (rows: readonly Record<string, unknown>[]): KnownEntry[] =>
  rows.map((row) => stored.sound(row)).filter((one) => entryKinds.understands(one));

// Of the messages that did not come from the operator, what the queue says of them, if that is not among
// the entries: it is written just before the message, so a page that begins with one lacks it.
const itemsOf = ({ sql }: LogFile, entries: readonly KnownEntry[]): Of<'queue'>[] => {
  const here = new Set(entries.filter(isOf('queue')).map(({ body }) => body.id));
  const keys = entries
    .filter(isOf('msg.user'))
    .filter(({ body }) => body.from !== 'operator' && !here.has(body.id))
    .map((one) => itemKey(one));
  if (keys.length === 0) return [];
  const rows = sql(
    `SELECT log, seq, text FROM d_in_force JOIN entries USING (log, seq)
     WHERE key IN (SELECT value FROM json_each(?))`,
  );
  return known(rows.all(JSON.stringify(keys))).filter(isOf('queue'));
};

interface Found {
  log: string;
  seq: number;
  size: number;
}

// The manager has read these by itself, and the chat shows nothing of it.
const reportsRead = 'reports_read' satisfies FluxItem;

// The reports that these items name, those of the last item first, and each once. One read for all of
// them, however many. An item does not say of which session a report is, so there is an index by the id
// alone. SQLite takes it only if the ids come first, hence the `CROSS JOIN`: with `IN` it reads every
// report there is, on each page and at each wake.
const reportsIn = ({ sql }: LogFile, items: readonly Of<'queue'>[]): Found[] => {
  const ids = new Set(
    items
      .toReversed()
      .filter(({ body }) => body.what !== reportsRead)
      .flatMap(({ body }) => (body.reports ?? []).map(({ id }) => id)),
  );
  if (ids.size === 0) return [];
  const rows = sql(
    `SELECT log, seq, named.value AS id, octet_length(text) AS size
     FROM json_each(?) AS named CROSS JOIN d_in_force AS report
       ON report.kind = 'report' AND json_extract(report.key, '$[2]') = named.value
     JOIN entries USING (log, seq) ORDER BY log DESC, seq DESC`,
  ).all(JSON.stringify([...ids]));
  const byId = new Map(
    rows.map(({ id, log, seq, size }) => [
      id,
      { log: String(log), seq: Number(seq), size: Number(size) },
    ]),
  );
  return [...ids].flatMap((id) => byId.get(id) ?? []);
};

const entriesAt = ({ sql }: LogFile, places: readonly Found[]): Entry[] =>
  sql(
    `SELECT log, seq, text FROM json_each(?) AS place JOIN entries
     ON log = json_extract(place.value, '$[0]') AND seq = json_extract(place.value, '$[1]')
     ORDER BY place.key`,
  )
    .all(JSON.stringify(places.map(({ log, seq }) => [log, seq])))
    .map((row) => stored.sound(row));

// Of an entry in this table, whether the app has not seen it.
const isNew = (table: string): string =>
  `${table}.seq > coalesce((SELECT value FROM json_each(?4) WHERE key = ${table}.log), 0)`;

// The newest first, each followed by its results.
const commandsTo = (
  { sql }: LogFile,
  session: string,
  { from, below, seen }: Commands,
): KnownEntry[] => {
  const commands = known(
    sql(
      `SELECT log, seq, text FROM d_about AS a JOIN d_facts USING (log, seq)
       JOIN entries USING (log, seq)
       WHERE a.session = ?1 AND result = 0 AND counts = 1 AND stamp >= ?2 AND stamp < ?3 AND (
         ${isNew('a')} OR EXISTS (
           SELECT 1 FROM d_about AS r WHERE r.id = a.id AND r.result = 1 AND ${isNew('r')}
         )
       ) ORDER BY stamp DESC, log DESC, seq DESC`,
    ).all(session, from, below, JSON.stringify(seen)),
  )
    .filter(isOf('command'))
    .filter(({ body }) => body.to === session && shownNames.has(body.name));
  if (commands.length === 0) return [];
  const results = known(
    sql(
      `SELECT log, seq, text FROM d_about JOIN d_facts USING (log, seq) JOIN entries USING (log, seq)
       WHERE id IN (SELECT value FROM json_each(?)) AND result = 1 AND counts = 1
       ORDER BY stamp, log, seq`,
    ).all(JSON.stringify(commands.map(({ body }) => body.id))),
  ).filter(isOf('command.result'));
  const byId = Map.groupBy(results, ({ body }) => body.id);
  return commands.flatMap((one) => [[one], byId.get(one.body.id) ?? []].flat());
};

// How many of these fit, from the first on.
const fitting = (sizes: readonly number[], room: number): number => {
  let left = room;
  const last = sizes.findIndex((size) => {
    left -= size;
    return left < 0;
  });
  return last === -1 ? sizes.length : last;
};

// `entries` is what the page has. If not all of it fits, what is oldest is left out, the reports before
// anything else.
const ofPage = (
  file: LogFile,
  session: string,
  entries: readonly Entry[],
  asked: Commands,
): Beside => {
  const here = entries.filter((one) => entryKinds.understands(one));
  const lacking = itemsOf(file, here);
  const small = [...lacking, ...commandsTo(file, session, asked)].map(({ text }) => text);
  const reports = reportsIn(file, [...lacking, ...here.filter(isOf('queue'))]);
  const sizes = [
    ...small.map((text) => Buffer.byteLength(text)),
    ...reports.map(({ size }) => size),
  ];
  const count = fitting(sizes, mostText);
  const named = entriesAt(file, reports.slice(0, Math.max(0, count - small.length)));
  return {
    texts: [...small.slice(0, count), ...named.map(({ text }) => text)],
    cut: count < sizes.length,
  };
};

// The reports that this entry names. They go to an app before it, as the app may not have been there
// when they were written. All of them, as one wake names few.
const reportsOf = (file: LogFile, one: Entry): Entry[] =>
  entryKinds.understands(one) && one.kind === 'queue'
    ? entriesAt(file, reportsIn(file, [one]))
    : [];

export const beside = { ofPage, reportsOf };

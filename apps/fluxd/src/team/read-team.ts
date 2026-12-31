import type { SessionRow } from '@flux/protocol';

import { boxLine } from './box-line.ts';
import { fitParts, type Part } from './fit-parts.ts';
import { memberBlock } from './member-block.ts';
import { memberReports, type ReportPart } from './member-reports.ts';
import { readLimits } from './read-limits.ts';
import type { Reader, TeamAnswer } from './reader.ts';
import { shownTitle } from './shown-title.ts';
import { countWords } from './count-words.ts';
import { team } from './team.ts';

interface Member {
  readonly head: Part;
  readonly builders: readonly Part[];
  readonly reports: readonly ReportPart[];
}

// How long the sentences about what is left out may get: of the whole answer, and of each member.
const forRest = 500;
const forEach = 160;
const mostNamed = 10;

const membersOf = (reader: Reader, open: readonly SessionRow[]): Member[] => {
  const { log } = reader;
  return open.map((row, at) => ({
    head: { text: memberBlock.head(reader, row), rank: 0, at },
    builders: team
      .openUnder(log, row.session)
      .map((one) => ({ text: memberBlock.line(reader, one), rank: 1, at })),
    reports: memberReports(reader, row),
  }));
};

const isNew = ({ report }: ReportPart): boolean => !report.isGiven;

// Of a member whose reports or Builders did not all fit.
const missing = ({ head: _head, ...rest }: Member, fits: ReadonlySet<Part>): string[] => {
  const reports = rest.reports.filter((one) => !fits.has(one)).length;
  const builders = rest.builders.filter((one) => !fits.has(one)).length;
  if (reports + builders === 0) return [];
  return [
    `Not shown for lack of room: ${String(reports)} reports, ${String(builders)} Builders. Call flux_read with its id for more.`,
  ];
};

// Not all, if they are many.
const some = (names: readonly string[]): string => {
  const more = names.length - mostNamed;
  return `${names.slice(0, mostNamed).join('; ')}${more > 0 ? `; and ${String(more)} more` : ''}`;
};

const settledWords = (reader: Reader, settled: readonly SessionRow[]): string => {
  const waiting = settled.flatMap((row) => {
    const count = (reader.news.get(row.session) ?? []).length;
    return count === 0 ? [] : [`${shownTitle(row)}, id ${row.session} (${String(count)})`];
  });
  return [
    `Settled, and not listed: ${String(settled.length)}.`,
    ...(waiting.length === 0
      ? []
      : [`Of these, some have reports that are new to you: ${some(waiting)}.`]),
  ].join(' ');
};

// They stand below no Lead that is listed, and the Director can still read them.
const aloneWords = ({ log, manager }: Reader): string[] => {
  const alone = team.nameFor(log, manager) === 'director' ? team.withoutLead(log) : [];
  if (alone.length === 0) return [];
  const names = alone.map((row) => `${shownTitle(row)}, id ${row.session}`);
  return [`Open Builders whose Lead is settled or deleted: ${some(names)}.`];
};

interface How {
  // In characters.
  readonly room?: number;
  // What is said of the reports that are new.
  readonly counted?: typeof countWords;
}

// The team of a manager as it stands: all that are open, with their last reports (6-director, 2).
export const readTeam = (
  reader: Reader,
  { room = readLimits.answer, counted = countWords }: How = {},
): TeamAnswer => {
  const { log, box, manager } = reader;
  const all = team.under(log, team.nameFor(log, manager));
  const settled = all.filter((row) => !team.isOpen(row));
  const members = membersOf(
    reader,
    all.filter((row) => team.isOpen(row)),
  );
  const last = [settledWords(reader, settled), ...aloneWords(reader), boxLine.line(log, box)];
  const taken = last.join('\n').length + forRest + forEach * members.length;
  const parts = members.flatMap(({ head, builders, reports }) => [head, ...builders, ...reports]);
  const fits = fitParts<Part>(parts, room - taken);
  const shown = members.filter(({ head }) => fits.has(head));
  const news = members.flatMap(({ reports }) => reports.filter((one) => isNew(one)));
  const shownNews = shown.flatMap(({ reports }) =>
    reports.filter((one) => isNew(one) && fits.has(one)),
  );
  const blocks = shown.map((one) =>
    [one.head, ...one.builders, ...one.reports]
      .filter((part) => fits.has(part))
      .map(({ text }) => text)
      .concat(missing(one, fits))
      .join('\n'),
  );
  const tooMany = members.length - shown.length;
  return {
    text: [
      ...(members.length === 0 ? ['No session of your team is open.'] : []),
      ...blocks,
      [
        ...(tooMany === 0
          ? []
          : [`Not shown for lack of room: ${String(tooMany)} more sessions of your team.`]),
        counted(reader, news.length, shownNews.length),
        ...last,
      ].join('\n'),
    ].join('\n\n'),
    shown: shownNews.map(({ report }) => report.id),
  };
};

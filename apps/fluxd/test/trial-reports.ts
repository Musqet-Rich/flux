import type { KnownEntry } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import { ofKind } from './entries-in.ts';
import { covers, isGiven, isWake, type Tried, type Way } from './trial-ways.ts';

type Report = Extract<KnownEntry, { kind: 'report' }>;

const isNamedBy = ({ body }: Way, id: string): boolean =>
  (body.reports ?? []).some((one) => one.id === id);

// Of a Lead: each Director may be given it once, the last one has it, and nobody else is given it.
const ofLead = (
  { team }: Tried,
  { body: { id }, session = '' }: Report,
  given: readonly Way[],
  its: readonly string[],
  last: string | undefined,
): string[] => {
  const having = given.filter((way) => covers(way, its, id));
  const again = having.filter(
    (way) =>
      isNamedBy(way, id) &&
      having.some((one) => one.session === way.session && one.last < way.last),
  );
  const isOut = last !== undefined && !having.some((way) => way.session === last);
  return [
    ...again.map((way) => `report ${id} of ${session} was given to ${way.session} again`),
    ...having
      .filter((way) => !team.directors.includes(way.session))
      .map((way) => `report ${id} of ${session} was given to ${way.session}`),
    ...(having.length === 0 || isOut ? [`report ${id} of ${session} is lost`] : []),
  ];
};

// Who was Director when, by the choices in the log.
const directorAt = (entries: readonly KnownEntry[], at: number): unknown =>
  ofKind(entries.slice(0, at), 'setting').findLast(({ body }) => body.name === 'director')?.body
    .value;

// What an agent said of a turn that the log has as finished stands in the log, as it said it.
const notWritten = ({ entries, reported }: Tried, all: readonly Report[]): string[] => {
  const written = new Map(all.map(({ body }) => [body.turn, body] as const));
  return ofKind(entries, 'turn.ended').flatMap(({ session = '', body: { how, turn, read } }) => {
    const said = read.map((id) => reported.get(id)).findLast((one) => one !== undefined);
    if (how !== 'finished' || said === undefined) return [];
    const { kind, needs, status } = written.get(turn) ?? {};
    return isDeepStrictEqual(said, { kind, needs, status })
      ? []
      : [`what ${session} reported of ${turn} is not in the log`];
  });
};

// Each report comes to its manager, which read what it came with. Of a Builder it is named by exactly one
// item. The Leads may have had several Directors, and none that is no longer one is woken.
export const trialReports = (tried: Tried, ways: readonly Way[]): string[] => {
  const { entries, team } = tried;
  const ends = ofKind(entries, 'turn.ended').map(({ body }) => body);
  // By what the agents have, and not by what the log says that they read.
  const known = new Set(tried.read);
  const settled = new Set(ends.flatMap(({ unsure }) => unsure ?? []).concat(tried.read));
  const given = ways.filter((way) => isGiven(way));
  const all = ofKind(entries, 'report');
  const last = team.directors.find((one) => one === directorAt(entries, entries.length));
  const managerOf = new Map(
    [...team.members].flatMap(([lead, its]) => its.map((one) => [one, lead] as const)),
  );
  return [
    ...given
      .filter((way) => (way.body.reports ?? []).length > 0 && !settled.has(way.id))
      .map(({ id }) => `${id} names reports and was not read`),
    // Its reports would come once more.
    ...ways
      .filter((way) => !isGiven(way) && known.has(way.id))
      .map(({ id }) => `${id} was read and is not given`),
    ...notWritten(tried, all),
    ...ways
      .filter((way) => isWake(way) && team.directors.includes(way.session))
      .filter((way) => way.was.includes('given') && directorAt(entries, way.at) !== way.session)
      .map(({ id, session }) => `wake ${id} came to ${session}, which was no Director`),
    ...all.flatMap((report) => {
      const { body, session = '' } = report;
      if (team.members.has(session)) {
        const its = all.filter((one) => one.session === session).map((one) => one.body.id);
        return ofLead(tried, report, given, its, last);
      }
      const naming = given.filter((way) => isNamedBy(way, body.id));
      const isRight =
        naming.length === 1 && naming.every((way) => way.session === managerOf.get(session));
      return isRight
        ? []
        : [`report ${body.id} of ${session} is named by ${String(naming.length)}`];
    }),
  ];
};

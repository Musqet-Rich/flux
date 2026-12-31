import type { KnownEntry } from '@flux/protocol';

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

// Each report comes to its manager, which read what it came with. Of a Builder it is named by exactly one
// item. The Leads may have had several Directors, and none that is no longer one is woken.
export const trialReports = (tried: Tried, ways: readonly Way[]): string[] => {
  const { entries, team } = tried;
  const ends = ofKind(entries, 'turn.ended').map(({ body }) => body);
  const settled = new Set(ends.flatMap(({ read, unsure }) => read.concat(unsure ?? [])));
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

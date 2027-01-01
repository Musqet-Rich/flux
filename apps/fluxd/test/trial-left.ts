import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import { covers, handoverIn, isGiven, type Tried, type Way } from './trial-ways.ts';

// Who was Director last among these.
const directorIn = (entries: readonly KnownEntry[]): unknown =>
  ofKind(entries, 'setting').findLast(({ body }) => body.name === 'director')?.body.value;

// Where the text of this message was made: as the agent began for that turn, or else where it was given.
const madeAt = (entries: readonly KnownEntry[], { id, body, last }: Way): number => {
  const begun = entries.findIndex(
    (one) =>
      one.kind === 'session.state' &&
      one.body.card?.message === id &&
      one.body.card.turn === body.turn,
  );
  return begun === -1 ? last : begun;
};

// The turns that run after these.
const runningIn = (entries: readonly KnownEntry[]): ReadonlySet<string> => {
  const last = new Map(ofKind(entries, 'session.state').map((one) => [one.session, one.body]));
  return new Set(
    [...last.values()].flatMap(({ doing, turn }) => (doing === 'none' ? [] : (turn?.id ?? []))),
  );
};

// The reports to this manager that nobody had been given in its place by then, and read.
const waitingIn = ({ team }: Tried, before: readonly KnownEntry[], manager: string): string[] => {
  const isDirector = directorIn(before) === manager;
  const members = isDirector ? [...team.members.keys()] : (team.members.get(manager) ?? []);
  const readers = new Set(isDirector ? team.directors : [manager]);
  const deleted = new Map(
    ofKind(before, 'session.deleted').map(({ session, body }) => [session, body.deleted]),
  );
  const running = runningIn(before);
  const items = new Map(
    ofKind(before, 'queue')
      .filter(({ session = '' }) => readers.has(session))
      .map(({ body }) => [body.id, { body }] as const),
  );
  const given = [...items.values()].filter(
    ({ body }) => body.status === 'given' && !running.has(body.turn ?? ''),
  );
  const reports = Map.groupBy(ofKind(before, 'report'), ({ session = '' }) => session);
  return members
    .filter((member) => deleted.get(member) !== true)
    .flatMap((member) => {
      const its = (reports.get(member) ?? []).map(({ body }) => body.id);
      return its.filter((id) => !given.some((one) => covers(one, its, id)));
    });
};

// A manager that begins anew is told how many reports wait for it besides those that it is shown.
export const trialLeft = (tried: Tried, ways: readonly Way[]): string[] =>
  ways.flatMap((way) => {
    const text = tried.texts.get(way.id) ?? '';
    if (!isGiven(way) || handoverIn(text) === undefined) return [];
    const said = Number(/(\d+) more waits? for you/u.exec(text)?.[1] ?? 0);
    const before = tried.entries.slice(0, madeAt(tried.entries, way));
    const waiting = waitingIn(tried, before, way.session);
    const left = waiting.filter((id) => !text.includes(`Report ${id}`)).length;
    return said === left
      ? []
      : [`${way.id} says that ${String(said)} more wait, and it is ${String(left)}`];
  });

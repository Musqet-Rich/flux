import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import { trialMayWait } from './trial-may-wait.ts';
import type { Tried, Way } from './trial-ways.ts';

const beginning = 'Your team now, as `flux_read` shows it:';

const lastOf = <K extends 'report' | 'session.deleted' | 'session.mark' | 'setting'>(
  entries: readonly KnownEntry[],
  kind: K,
  isIt: (one: Extract<KnownEntry, { kind: K }>) => boolean,
): Extract<KnownEntry, { kind: K }> | undefined =>
  ofKind(entries, kind).findLast((one) => isIt(one));

// Of a manager its members that are neither settled nor deleted. Nothing for anybody else.
const membersOf = (
  { team }: Tried,
  before: readonly KnownEntry[],
  session: string,
): readonly string[] | undefined => {
  const director = lastOf(before, 'setting', ({ body }) => body.name === 'director')?.body.value;
  const all = director === session ? [...team.members.keys()] : team.members.get(session);
  return all?.filter((one) => {
    const erased = lastOf(before, 'session.deleted', (its) => its.session === one)?.body.deleted;
    const place = lastOf(before, 'session.mark', (its) => its.session === one)?.body.value;
    return erased !== true && !JSON.stringify(place ?? null).includes('"settled"');
  });
};

// Those that it had written by then. Nothing if it wrote some at that very moment.
const notesAt = ({ noted }: Tried, session: string, time: number): string | undefined => {
  const its = noted.filter((one) => one.session === session && one.at <= time);
  return its.some(({ at }) => at === time) ? undefined : its.at(-1)?.text;
};

// A manager whose context was cleared knows nothing any more. So the first message that it reads afterwards
// has its team, the last report of each member, if there is room, and its notes as they were at the clear.
export const trialAnew = (tried: Tried, ways: readonly Way[]): string[] => {
  const { entries, read, texts } = tried;
  const known = new Set(read);
  return entries.flatMap((one, at) => {
    const { session = '', time } = one;
    if (one.kind !== 'note' || (one.body.history ?? null) === null) return [];
    const first = ways
      .filter((way) => way.session === session && way.last > at && known.has(way.id))
      .toSorted((a, b) => a.last - b.last)[0];
    if (first === undefined) return [];
    // It is written once more as given, with the reports that it names, after its text was made.
    const given = entries.findIndex(
      (its) =>
        its.kind === 'queue' &&
        its.body.id === first.id &&
        its.body.status === 'given' &&
        its.body.turn === first.body.turn,
    );
    const text = texts.get(first.id) ?? '';
    const notes = notesAt(tried, session, time);
    // One that came while its agent was being started for that turn waits for the next wake, and nothing older is shown.
    const begun = ofKind(entries, 'session.state').find(
      (its) =>
        its.session === session &&
        its.body.card?.message === first.id &&
        its.body.card.turn === first.body.turn,
    );
    const start = begun === undefined ? -1 : entries.indexOf(begun);
    // Its text is made as that agent begins: one that was settled by then is not in it any more.
    const made = Math.max(first.last, start);
    const members = membersOf(tried, entries.slice(0, made), session);
    if (members === undefined) return [];
    const meanwhile = entries.slice(given, made);
    const reports = members
      .filter((member) => !meanwhile.some((its) => its.kind === 'report' && its.session === member))
      .flatMap(
        (member) =>
          lastOf(entries.slice(0, given), 'report', (its) => its.session === member)?.body.id ?? [],
      );
    const waits = trialMayWait(tried, ways, first, given);
    return [
      ...(text.includes(beginning) ? [] : ['its team']),
      ...(notes === undefined || text.includes(notes) ? [] : [`its notes, ${notes}`]),
      ...reports
        .filter((id) => !text.includes(`Report ${id}`) && !waits(id))
        .map((id) => `report ${id}`),
    ].map((what) => `${session} was cleared, and ${first.id} does not have ${what}`);
  });
};

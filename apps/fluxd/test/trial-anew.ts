import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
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
// has its team, the last report of each member, and its notes as they were at the clear.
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
    const before = entries.slice(0, first.last);
    const members = membersOf(tried, before, session);
    if (members === undefined) return [];
    const text = texts.get(first.id) ?? '';
    const notes = notesAt(tried, session, time);
    // One that came while its agent was being started waits for the next wake, and nothing older is shown.
    const begun = ofKind(entries, 'session.state').find(
      (its) => its.session === session && its.body.card?.message === first.id,
    );
    const meanwhile = begun === undefined ? [] : entries.slice(first.last, entries.indexOf(begun));
    const reports = members
      .filter((member) => !meanwhile.some((its) => its.kind === 'report' && its.session === member))
      .flatMap(
        (member) => lastOf(before, 'report', (its) => its.session === member)?.body.id ?? [],
      );
    return [
      ...(text.includes(beginning) ? [] : ['its team']),
      ...(notes === undefined || text.includes(notes) ? [] : [`its notes, ${notes}`]),
      ...reports.filter((id) => !text.includes(`Report ${id}`)).map((id) => `report ${id}`),
    ].map((what) => `${session} was cleared, and ${first.id} does not have ${what}`);
  });
};

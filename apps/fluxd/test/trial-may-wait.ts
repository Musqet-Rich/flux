import type { EntryBodies, KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import { isWake, type Tried, type Way } from './trial-ways.ts';

// Besides those that need somebody a message has 20 new reports at most.
const mostOthers = 20;

const isNeed = ({ kind, needs }: EntryBodies['report']): boolean =>
  kind === 'question' || kind === 'blocked' || needs !== 'none';

const isIn = (text: string, id: string): boolean => text.includes(`Report ${id}`);

// The reports that somebody had been given by then, and that did not come back unread.
const hadBy = (entries: readonly KnownEntry[], given: number): ReadonlySet<string> => {
  const items = ofKind(entries.slice(0, given), 'queue').map(({ body }) => body);
  const last = new Map(items.map((body) => [body.id, body] as const));
  const had = [...last.values()].filter(({ status }) => status === 'given');
  return new Set(had.flatMap(({ reports }) => (reports ?? []).map(({ id }) => id)));
};

// The wakes after that message that were read, by this manager, or by whoever was Director then if it was.
const wakesAfter = ({ entries, read }: Tried, ways: readonly Way[], first: Way): Way[] => {
  const directorAt = (at: number): unknown =>
    ofKind(entries.slice(0, at), 'setting').findLast(({ body }) => body.name === 'director')?.body
      .value;
  const isDirector = directorAt(first.last) === first.session;
  return ways
    .filter((way) => isWake(way) && way.last > first.last && read.includes(way.id))
    .filter(({ session, last }) => session === (isDirector ? directorAt(last) : first.session))
    .toSorted((a, b) => a.last - b.last);
};

// Of the last reports those that the first message after a clear lacks may come in a later wake: only if nobody
// is needed for them, that message and each wake in between are full, it says how many wait, and none that is
// newer came before them. One that never comes may not. `given`: where that message names its reports.
export const trialMayWait = (
  tried: Tried,
  ways: readonly Way[],
  first: Way,
  given: number,
): ((id: string) => boolean) => {
  const { entries, texts } = tried;
  const had = hadBy(entries, given);
  const all = ofKind(entries, 'report');
  const others = all.filter(({ body }) => !isNeed(body) && !had.has(body.id));
  const stopped = new Set(
    ofKind(entries, 'command').flatMap(({ body }) => (body.name === 'session.stop' ? body.to : [])),
  );
  const isSaid = /[1-9]\d* more waits? for you/u.test(texts.get(first.id) ?? '');
  const messages = [first, ...wakesAfter(tried, ways, first)].map(({ id }) => texts.get(id) ?? '');
  // Each with what is new in it.
  const brought = messages.map((text, at) =>
    others.filter(
      ({ body: { id } }) => isIn(text, id) && !messages.slice(0, at).some((one) => isIn(one, id)),
    ),
  );
  return (id) => {
    const place = others.findIndex(({ body }) => body.id === id);
    const mine = others[place];
    const comes = brought.findIndex((its) => mine !== undefined && its.includes(mine));
    if (!isSaid || mine === undefined || comes < 1) return false;
    // Those that wake a manager go before those that only inform it, as each does of a session that is stopped.
    const mayInform = mine.body.kind === 'progress' || stopped.has(mine.session ?? '');
    return brought.slice(0, comes).every(
      (its) =>
        its.length >= mostOthers &&
        its.every((one) => {
          const mayGoFirst = mayInform && one.body.kind !== 'progress';
          return others.indexOf(one) < place || mayGoFirst;
        }),
    );
  };
};

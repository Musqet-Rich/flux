import type { FoundPart, Place, SearchHit, SessionRow } from '@flux/protocol';
import { searchText } from '@flux/protocol';

import { timeAgo } from '../list/time-ago.ts';

// Where a row leads.
export type SearchGoal =
  // `place`: of the message in it.
  { to: 'session'; session: string; place?: Place | undefined } | { to: 'settings'; page: string };

export interface SearchRow {
  // The same for as long as it is the same thing.
  id: string;
  group: 'Sessions' | 'Messages' | 'Settings';
  text: string;
  // Where the words are in `text`.
  found: readonly FoundPart[];
  // Said below it.
  about: string | undefined;
  goal: SearchGoal;
}

interface SearchedIn {
  sessions: readonly SessionRow[];
  // What the box found for these words, or for those before.
  hits: readonly SearchHit[];
  pages: readonly { id: string; name: string }[];
  now: number;
}

// So many sessions, and before anything is typed.
const mostSessions = 8;
const newestSessions = 5;

const nameOf = (title: string): string => (title.trim() === '' ? 'No title' : title);

const partsIn = (text: string, words: readonly string[]): readonly FoundPart[] | undefined =>
  words.length === 0 ? [] : searchText.partsIn(text, words);

const sessionRow = (
  { session, title, time }: { session: string; title: string; time: number | undefined },
  found: readonly FoundPart[],
  now: number,
): SearchRow => ({
  id: `session ${session}`,
  group: 'Sessions',
  text: nameOf(title),
  found,
  about: time === undefined ? undefined : timeAgo(time, now),
  goal: { to: 'session', session },
});

const sayers = { operator: 'You', agent: 'Agent', title: undefined } as const;

const messageRow = (hit: SearchHit, now: number): SearchRow => {
  const { session, place, text, found = [], by, title, time } = hit;
  const about = [
    by && sayers[by],
    title === undefined ? undefined : nameOf(title),
    time === undefined ? undefined : timeAgo(time, now),
  ];
  return {
    id: `message ${session} ${place.log} ${String(place.seq)}`,
    group: 'Messages',
    text,
    found,
    about: about.filter((part) => part !== undefined).join(' · ') || undefined,
    goal: { to: 'session', session, place },
  };
};

// What the search shows for what is typed: sessions by their title, as the app knows them, then what
// was said, as the box found it, then the pages of the settings. Before anything is typed, the
// sessions in which something happened last.
export const searchRows = (
  typed: string,
  { sessions, hits, pages, now }: SearchedIn,
): readonly SearchRow[] => {
  const words = searchText.words(typed);
  if (words.length === 0 && typed.trim() !== '') return [];
  const listed = new Set(sessions.map(({ session }) => session));
  const known = sessions
    .toSorted((a, b) => b.active - a.active)
    .flatMap(({ session, title, active }) => {
      const found = partsIn(title, words);
      return found ? [sessionRow({ session, title, time: active }, found, now)] : [];
    })
    .slice(0, words.length === 0 ? newestSessions : mostSessions);
  // Settled so long ago that the list lacks them.
  const old = hits
    .filter(({ by, session }) => by === 'title' && !listed.has(session))
    .map(({ session, text, found = [], time }) =>
      sessionRow({ session, title: text, time }, found, now),
    );
  return [
    ...known,
    ...old,
    ...hits.filter(({ by }) => by !== 'title').map((hit) => messageRow(hit, now)),
    ...pages.flatMap(({ id, name }): SearchRow[] => {
      const found = partsIn(name, words);
      return found
        ? [
            {
              id: `settings ${id}`,
              group: 'Settings',
              text: name,
              found,
              about: undefined,
              goal: { to: 'settings', page: id },
            },
          ]
        : [];
    }),
  ];
};

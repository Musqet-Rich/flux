import { useEffect, useMemo, useState } from 'react';

import { shownSessions } from '../list/shown-sessions.ts';
import type { AppParts } from '../page/app-parts.ts';
import { messageSearch } from '../search/message-search.ts';
import { searchSays } from '../search/search-says.ts';
import type { SearchRow } from '../search/search-rows.ts';
import { searchRows } from '../search/search-rows.ts';
import { useWatched } from './useWatched.ts';

export interface SearchView {
  typed: string;
  type: (text: string) => void;
  rows: readonly SearchRow[];
  says: string | undefined;
}

// What is typed in the search and what is found, for as long as it is open.
export const useSearch = (
  { connection, clock, places }: Pick<AppParts, 'connection' | 'clock' | 'places'>,
  pages: readonly { id: string; name: string }[],
): SearchView => {
  const [typed, setTyped] = useState('');
  const search = useMemo(() => messageSearch(connection), [connection]);
  useEffect(() => search.close, [search]);
  const found = useWatched(search);
  const now = useWatched(clock);
  const put = useWatched(places.order.put);
  const { sessions } = shownSessions(useWatched(connection.sessions), put, now);
  const { state } = useWatched(connection);
  const rows = searchRows(typed, { sessions, hits: found.hits, pages, now });
  return {
    typed,
    type: (text) => {
      setTyped(text);
      search.look(text);
    },
    rows,
    says: searchSays({ typed, count: rows.length }, found, state),
  };
};

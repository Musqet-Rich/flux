import type { Search } from '../src/search/open-search.ts';

// Of a box that finds nothing.
export const noSearch: Pick<Search, 'asker'> = {
  asker: () => () => Promise.resolve({ hits: [] }),
};

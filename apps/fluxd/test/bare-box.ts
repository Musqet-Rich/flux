import { noDetails } from './no-details.ts';
import { noRepos } from './no-repos.ts';
import { noSearch } from './no-search.ts';

// What a box has beside its log, of one that has none of it.
export const bareBox = {
  details: noDetails,
  repos: noRepos,
  search: noSearch,
  hasCommand: (): boolean => false,
  notes: { path: (session: string): string => `/notes/${session}.md` },
  forget: (): Promise<void> => Promise.resolve(),
};

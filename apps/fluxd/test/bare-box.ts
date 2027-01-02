import { AccountWishes } from '../src/account-wishes.ts';
import type { SessionParts } from '../src/session/session-parts.ts';
import { noDetails } from './no-details.ts';
import { noGithub } from './no-github.ts';
import { noRepos } from './no-repos.ts';
import { noSearch } from './no-search.ts';

const pullRequests: SessionParts['pullRequests'] = {
  last: () => {},
  look: () => Promise.resolve('no_program'),
};

// What a box has beside its log, of one that has none of it.
export const bareBox = {
  details: noDetails,
  repos: noRepos,
  github: noGithub,
  search: noSearch,
  pullRequests,
  others: { of: (): undefined => undefined, watch: () => (): void => {} },
  hasCommand: (): boolean => false,
  accountWishes: new AccountWishes(),
  notes: {
    path: (session: string): string => `/notes/${session}.md`,
    begin: (): void => {},
    read: (): string | undefined => undefined,
  },
  forget: (): Promise<void> => Promise.resolve(),
};

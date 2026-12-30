import { noDetails } from './no-details.ts';
import { noRepos } from './no-repos.ts';

// What a box has beside its log, of one that has none of it.
export const bareBox = {
  details: noDetails,
  repos: noRepos,
  hasCommand: (): boolean => false,
  forget: (): Promise<void> => Promise.resolve(),
};

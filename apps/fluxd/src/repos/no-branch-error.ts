import { RepoError } from './repo-error.ts';

// The repo can be had, but not this branch of it. Without a name for the branch it would have worked.
export class NoBranchError extends RepoError {
  constructor(branch: string, where: string) {
    super(`${where} has no branch "${branch}".`);
    this.name = 'NoBranchError';
  }
}

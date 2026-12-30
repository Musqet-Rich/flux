import { RepoError } from '../repos/repo-error.ts';

// Nobody can say then what is left out, and a repo is where the sign-ins of a project are.
export const cannotTell = (): RepoError =>
  new RepoError(
    'git cannot read the repo of this folder, so Flux cannot tell what it leaves out, and shows nothing of it.',
  );

import type { Ran } from '../repos/run-program.ts';
import { whyGitFailed } from '../repos/why-git-failed.ts';

// Throws a RepoError for a git that did not do what it was started for.
export const mustBeDone = (ran: Ran): void => {
  if (ran.how !== 'done') {
    throw whyGitFailed(ran, 'git took too long to look at the files of this session.');
  }
};

import type { Page } from '../page.ts';
import { steps } from '../steps.ts';
import type { Computer } from './computer.ts';

// A repo of the person that is on another machine, under a name that no machine can have: the git of that
// computer looks for it in a folder.
const address = 'https://repos.invalid/team/web';

// Starts a session in that repo, which gets a worktree.
export const workInRepo = async ({ type }: Computer, page: Page): Promise<void> => {
  const lines = [
    'git config --global user.name Somebody',
    'git config --global user.email somebody@example.com',
    // No upkeep that git goes on with after a command, as all files of the home are compared.
    'git config --global gc.auto 0',
    'git config --global maintenance.auto false',
    'git config --global url./tmp/remotes/.insteadOf https://repos.invalid/',
    'git init --quiet --bare --initial-branch=main /tmp/remotes/team/web.git',
    `git clone --quiet ${address} /tmp/web`,
    'cd /tmp/web',
    "echo '# Web' > readme.md",
    'git add readme.md',
    'git commit --quiet --message First',
    'git push --quiet origin HEAD:main',
  ];
  const { status, said } = await type(lines.join(' && '));
  if (status !== 0) throw new TypeError(said);
  await steps.startInRepo(page, address, 'the first job');
};

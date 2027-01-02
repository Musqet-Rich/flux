import { openRepos } from '../src/repos/open-repos.ts';
import { wanted } from './wanted.ts';

// Run as a program of its own by `put-back.test.ts`. It makes a worktree, and is killed by the git that the
// test has put before the real one.
const [, , data = '', top = '', name = ''] = process.argv;

const repos = openRepos({
  env: process.env,
  folder: data,
  box: 'a-box',
  reposFolder: top,
  home: process.env['HOME'] ?? '',
});
await repos.worktree(wanted(name));

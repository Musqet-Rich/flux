import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A repo with a commit, and then one file changed, one gone and one new. Gives its folder.
export const changedRepo = (home: string): string => {
  const folder = join(home, 'changed-repo');
  mkdirSync(folder);
  const env = {
    PATH: process.env['PATH'] ?? '',
    HOME: home,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const person = ['-c', 'user.name=A Person', '-c', 'user.email=person@example.invalid'];
  const git = (...args: string[]): void => {
    execFileSync('git', [...person, ...args], { cwd: folder, env, stdio: 'pipe' });
  };
  git('init', '--quiet');
  writeFileSync(join(folder, 'changed.txt'), 'one\ntwo\n');
  writeFileSync(join(folder, 'gone.txt'), 'one\n');
  git('add', '.');
  git('commit', '--quiet', '-m', 'one');
  git('rm', '--quiet', 'gone.txt');
  writeFileSync(join(folder, 'changed.txt'), 'one\n2\n');
  writeFileSync(join(folder, 'new.txt'), 'one\n');
  return folder;
};

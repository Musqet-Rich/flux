import { execFileSync } from 'node:child_process';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A repo with a commit, and then one file changed, one gone and some new. Gives its folder.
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
  writeFileSync(join(folder, '.gitignore'), 'node_modules/\n');
  for (const name of ['node_modules', 'src']) {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, 'a.js'), 'one\n');
  }
  // More than one part of an answer.
  writeFileSync(join(folder, 'src', 'long.txt'), 'a line\n'.repeat(30_000));
  symlinkSync('/etc', join(folder, 'elsewhere'));
  return folder;
};

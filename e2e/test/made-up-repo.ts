import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Under a name that no machine can have. The git of the made-up home looks for it in a folder.
const host = 'https://repos.invalid/';

// A repo of the person on another machine, with one commit. Gives the address that they know it by.
export const madeUpRepo = async (env: Record<string, string>, folder: string): Promise<string> => {
  const name = 'team/web';
  const [remote, work] = [join(folder, 'remotes', `${name}.git`), join(folder, 'first')];
  const home = env['HOME'] ?? folder;
  // No upkeep that git goes on with after a command: its lock would come and go between two looks at all files.
  const settings = `[user]
  name = Somebody
  email = somebody@example.com
[init]
  defaultBranch = main
[gc]
  auto = 0
[maintenance]
  auto = false
[url "${join(folder, 'remotes')}/"]
  insteadOf = ${host}
`;
  await writeFile(join(home, '.gitconfig'), settings);
  await mkdir(remote, { recursive: true });
  await mkdir(work);
  await writeFile(join(work, 'readme.md'), '# Web\n');
  execFileSync('git', ['init', '--quiet', '--bare', remote], { env });
  for (const args of [
    ['init', '--quiet'],
    ['add', 'readme.md'],
    ['commit', '--quiet', '-m', 'The first'],
    ['push', '--quiet', remote, 'main'],
  ]) {
    execFileSync('git', args, { env, cwd: work });
  }
  return host + name;
};

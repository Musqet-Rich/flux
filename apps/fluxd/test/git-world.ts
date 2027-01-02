import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, onTestFinished } from 'vitest';

import type { Repos, ReposOptions } from '../src/repos/open-repos.ts';
import { openRepos } from '../src/repos/open-repos.ts';
import { BOX } from './box-log.ts';
import type { FirstRepo, KeptRepo, Remote } from './git-remotes.ts';
import { firstRepo, keepFirst, remoteIn } from './git-remotes.ts';
import { tempFolder } from './temp-folder.ts';

export interface GitWorld {
  readonly home: string;
  // The folder that holds the repos.
  readonly top: string;
  // The data folder.
  readonly data: string;
  readonly env: Readonly<Record<string, string>>;
  // Runs the real git here, as a person would. Gives what it says.
  readonly git: (folder: string, ...args: string[]) => string;
  // A repo that only a server has.
  readonly remote: (path: string) => Remote;
  // The same with one commit in it, "one" on `main`. It is copied, so no git runs for it.
  readonly filled: (path: string) => FirstRepo;
  // Puts a program before all others.
  readonly program: (name: string, script: string) => void;
  // From now on this line of a shell script runs before git does, whose arguments it can see.
  readonly before: (line: string) => void;
  readonly open: (options?: Partial<ReposOptions>) => Repos;
  // Ends all git that the opened ones still run, and waits for it.
  readonly close: () => Promise<void>;
}

// The folder of the real git. What a Mac has on its PATH only looks for that one and starts it, which
// takes twice as long again as git itself.
const programs = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trimEnd();

// Nothing that git would do later by itself: it goes on after the test, in a folder that is to go.
const config = (remotes: string): string => `[user]
	name = A Person
	email = person@example.invalid
[init]
	defaultBranch = main
	templateDir =
[gc]
	auto = 0
[maintenance]
	auto = false
[url "${remotes}/"]
	insteadOf = https://example.invalid/
[url "${remotes}/ssh/"]
	insteadOf = git@only-ssh.invalid:
[url "${remotes}/nothing/"]
	insteadOf = https://only-ssh.invalid/
	insteadOf = git@example.invalid:
`;

// Takes the place of ssh, whose settings are those of whoever runs the test. It knows one alias.
const ssh = `#!/bin/sh
[ "$1" = -G ] || exit 255
[ "$3" = work ] && echo "hostname example.invalid" || echo "hostname $3"
`;

let kept: KeptRepo = { folder: '', clone: '', first: '' };

const opening = (from: ReposOptions): Pick<GitWorld, 'open' | 'close'> => {
  const opened: Repos[] = [];
  const asked: Promise<unknown>[] = [];
  const watched = <T>(asking: Promise<T>): Promise<T> => {
    asked.push(asking);
    return asking;
  };
  return {
    open: (options = {}) => {
      const repos = openRepos({ ...from, ...options });
      opened.push(repos);
      return {
        ...repos,
        list: () => watched(repos.list()),
        check: (one) => watched(repos.check(one)),
        worktree: (one) => watched(repos.worktree(one)),
        leaving: (one) => watched(repos.leaving(one)),
        forget: (folder) => watched(repos.forget(folder)),
        finish: (isNamed) => watched(repos.finish(isNamed)),
      };
    },
    close: async () => {
      for (const repos of opened) repos.close();
      await Promise.allSettled(asked);
    },
  };
};

const worldIn = (root: string): GitWorld => {
  const [home, bin, remotes] = [join(root, 'home'), join(root, 'bin'), join(root, 'remotes')];
  const [top, data] = [join(home, 'code'), join(root, 'data')];
  for (const folder of [top, bin, data, remotes]) mkdirSync(folder, { recursive: true });
  const settings = join(home, '.gitconfig');
  writeFileSync(settings, config(remotes));
  const env = {
    PATH: `${bin}:${programs}:${process.env['PATH'] ?? ''}`,
    HOME: home,
    GIT_CONFIG_GLOBAL: settings,
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const git: GitWorld['git'] = (folder, ...args) =>
    execFileSync('git', args, { cwd: folder, env, encoding: 'utf8', stdio: 'pipe' }).trimEnd();
  const program: GitWorld['program'] = (name, script) => {
    writeFileSync(join(bin, name), script, { mode: 0o755 });
  };
  program('ssh', ssh);
  return {
    home,
    top,
    data,
    env,
    git,
    remote: (path) => remoteIn(root, git, path),
    filled: (path) => firstRepo(kept, root, path),
    program,
    before: (line) => {
      // Each call of git would go through it all the same.
      if (line === '') {
        rmSync(join(bin, 'git'), { force: true });
        return;
      }
      program('git', `#!/bin/sh\n${line}\nexec ${programs}/git "$@"\n`);
    },
    ...opening({ env, folder: data, box: BOX, reposFolder: top, home }),
  };
};

// Once for all tests of a file that uses this one.
let keptIn = '';
beforeAll(() => {
  keptIn = realpathSync(mkdtempSync(join(tmpdir(), 'fluxd-test-')));
  kept = keepFirst(keptIn, worldIn(keptIn).git);
});
afterAll(() => {
  rmSync(keptIn, { recursive: true, force: true });
});

// Real git in throwaway folders. Two servers are folders as well, so nothing goes over a network.
export const gitWorld = async (): Promise<GitWorld> => {
  // The system's temp folder may be behind a link.
  const world = worldIn(realpathSync(await tempFolder()));
  // This is done before the folder goes, also after a test that failed.
  onTestFinished(world.close);
  return world;
};

// The clone that a person made, in a folder of this name.
export const personsClone = (
  { git, top }: GitWorld,
  remote: Remote | FirstRepo,
  as = remote.name.split('/').at(-1) ?? '',
): string => {
  const folder = join(top, as);
  mkdirSync(dirname(folder), { recursive: true });
  if ('cloneInto' in remote) remote.cloneInto(folder);
  else git(top, 'clone', '--quiet', `https://${remote.name}`, folder);
  return folder;
};

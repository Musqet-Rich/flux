import { execFileSync } from 'node:child_process';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { emptyFolder } from '../empty-folder.ts';
import type { Place } from './look-at.ts';
import type { Running } from './running.ts';
import { running } from './running.ts';

export interface Planted extends Pick<Running, 'end' | 'endStarted' | 'hang' | 'hangUp'> {
  readonly place: Place;
  readonly at: (path: string) => string;
  readonly git: (...args: readonly string[]) => void;
  readonly sessions: string[];
}

// A home with a repo in it, and something of each kind that is compared.
const home = async (
  at: Planted['at'],
  env: Readonly<Record<string, string>>,
): Promise<{ repo: string; git: Planted['git'] }> => {
  const repo = at('home/repos/web');
  const git = (...args: readonly string[]): void =>
    void execFileSync('git', ['-C', repo, ...args], { env, stdio: 'pipe' });
  await mkdir(repo, { recursive: true });
  await mkdir(at('home/.claude'));
  await mkdir(at('home/.flux'));
  await writeFile(at('home/.claude/settings.json'), '{}');
  await writeFile(at('home/.flux/key'), 'made up', { mode: 0o600 });
  await writeFile(at('home/.flux/log'), 'one');
  await symlink('key', at('home/.flux/link'));
  await writeFile(
    at('home/.gitconfig'),
    // Without the upkeep that git goes on with after a command.
    '[user]\n  name = Somebody\n  email = somebody@example.com\n[gc]\n  auto = 0\n[maintenance]\n  auto = false\n',
  );
  git('init', '--quiet', '--initial-branch=main');
  git('commit', '--quiet', '--allow-empty', '-m', 'one');
  git('worktree', 'add', '--quiet', '-b', 'v2/one', at('home/.flux/one'));
  return { repo, git };
};

export const planted = async (t: TestContext): Promise<Planted> => {
  // A name that could be taken for a branch or a worktree of whoever acts.
  const root = join(await emptyFolder(t), 'flux-theirs');
  const at = (path: string): string => join(root, path);
  const env = { HOME: at('home'), PATH: process.env['PATH'] ?? '', GIT_CONFIG_NOSYSTEM: '1' };
  const { repo, git } = await home(at, env);
  const { pid, relay, ...ends } = await running(t);
  const sessions = ['one'];
  return {
    at,
    git,
    sessions,
    ...ends,
    place: {
      root,
      env,
      repo,
      leftOut: [
        { path: /^home\/\.flux\/log$/u, why: 'it is written all the time', isThere: true },
        { path: /^home\/repos\/web\/\.git$/u, why: 'here only the words of git count' },
      ],
      others: { branches: /\/heads\/flux-/u, worktrees: /^theirs\//u },
      programs: [pid],
      relay,
      asks: { sessions: () => Promise.resolve(sessions) },
    },
  };
};

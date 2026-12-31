import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { World } from '../begin.ts';

export interface Person {
  // The clone that both use.
  readonly repo: string;
  // All branches that it has now, or those of them that are checked out in a worktree.
  readonly branches: (which?: 'all' | 'checked out') => string[];
}

const topic = 'refs/heads/v2/topic';

// What a person has in the home that V2 and V3 share: the settings of the agent, what it has kept of
// another project, and a clone of the repo.
export const person = async ({
  box: { env },
  repo: address,
}: Pick<World, 'box' | 'repo'>): Promise<Person> => {
  const at = (path: string): string => join(env['HOME'] ?? '', path);
  const repo = at('repos/web');
  const git = (...args: readonly string[]): string =>
    execFileSync('git', args, { env, encoding: 'utf8', stdio: 'pipe' });
  await mkdir(at('.claude/projects/another-one'), { recursive: true });
  await mkdir(at('repos'));
  await writeFile(at('.claude/settings.json'), '{"model":"default"}\n');
  await writeFile(at('.claude/CLAUDE.md'), 'Be brief.\n');
  await writeFile(at('.claude/projects/another-one/talk.jsonl'), '{"type":"user"}\n');
  git('clone', '--quiet', address, repo);
  // The remote has it, so either of the two can be asked for it.
  git('-C', repo, 'push', '--quiet', 'origin', `main:${topic}`);
  return {
    repo,
    branches: (which = 'all') =>
      git('-C', repo, 'branch', '--format=%(refname:short) %(worktreepath)')
        .trimEnd()
        .split('\n')
        .map((one) => one.split(' '))
        .filter(([, worktree]) => which === 'all' || worktree !== '')
        .map(([name = '']) => name),
  };
};

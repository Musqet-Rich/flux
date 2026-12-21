import type { FluxEvent } from '@flux/protocol';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { gitIn } from '../../test/git-in.ts';
import { tempRepo } from '../../test/temp-repo.ts';
import { createGitService } from '../create-git-service.ts';
import type { PrSighting } from '../pr-known.ts';
import type { PrState } from '../pr-poller-parse.ts';
import { mergedWorktree } from './merged-worktree.ts';

// The merged check on real git (ADR 0063 slice 32): a commit made after the PR merged, which only
// the session's branch holds, keeps the worktree, since deleting that branch later would lose it.
// Once origin holds it, or HEAD is the merged head, nothing exists only there.

const published: FluxEvent = {
  session: 's1',
  seq: 1,
  ts: '2026-12-01T00:00:00.000Z',
  type: 'pr.published',
  payload: { provider: 'github', url: 'u', repo: 'o/r', identifier: '1', action: 'created' },
};

const commit = async (worktree: string, name: string): Promise<string> => {
  await writeFile(join(worktree, name), `${name}\n`);
  gitIn(worktree, ['add', '-A']);
  gitIn(worktree, ['-c', 'user.email=t@x', '-c', 'user.name=t', 'commit', '-qm', name]);
  return gitIn(worktree, ['rev-parse', 'HEAD']).trim();
};

test('a commit after the merge that only the branch holds keeps the worktree', async () => {
  const { root, repo } = await tempRepo();
  const origin = join(root, 'origin.git');
  gitIn(repo, ['clone', '-q', '--bare', repo, origin]);
  gitIn(repo, ['remote', 'add', 'origin', origin]);
  const git = createGitService();
  const worktree = join(root, 'wt');
  await git.addWorktree(repo, worktree, 'flux/s1', 'main');
  const headSha = await commit(worktree, 'a.txt');
  gitIn(worktree, ['push', '-q', 'origin', 'flux/s1']);
  const record = { session: 's1', worktree, branch: 'flux/s1' } as Parameters<
    typeof mergedWorktree.isMerged
  >[1];
  const state = { repo: 'o/r', number: 1, state: 'MERGED', headSha } as PrState;
  const unread: PrSighting[] = [];
  const sources = {
    git,
    log: { prHistory: () => [published] },
    state: () => state,
    // Never read before the poller watched it.
    known: () => unread.at(0),
  };
  await expect(mergedWorktree.isMerged(sources, record)).resolves.toBe(true);
  await commit(worktree, 'b.txt');
  await expect(mergedWorktree.isMerged(sources, record)).resolves.toBe(false);
  gitIn(worktree, ['push', '-q', 'origin', 'flux/s1']);
  await expect(mergedWorktree.isMerged(sources, record)).resolves.toBe(true);
});

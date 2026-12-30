import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { wanted } from '../../test/wanted.ts';
import { inTurn } from './in-turn.ts';
import { leaveWorktree } from './leave-worktree.ts';
import type { Git } from './open-git.ts';
import { type OwnWorktrees, ownWorktrees } from './own-worktrees.ts';

const { session } = wanted('');

interface World {
  readonly top: string;
  readonly places: OwnWorktrees;
  readonly git: Git & { run: ReturnType<typeof vi.fn<Git['run']>> };
}

// A git that says this to all.
const world = async (output: string): Promise<World> => {
  const data = realpathSync(await tempFolder());
  const top = join(data, 'worktrees');
  mkdirSync(top);
  const run = vi.fn<Git['run']>().mockResolvedValue({ how: 'done', code: 0, output, said: '' });
  const git = { run, hostOf: (alias: string) => Promise.resolve(alias), close: () => {} };
  return { top, places: ownWorktrees(data), git };
};

test('a folder in the worktree of somebody else is none of its own', async () => {
  const { top, places, git } = await world(
    '/another/worktree\n/another/.git/worktrees/a\n/another/.git\n',
  );
  const folder = join(top, `${session}-1`);
  mkdirSync(folder);
  const its = { git, places, inTurn: inTurn() };
  expect(await leaveWorktree.look(its, { session, folder, merged: [] })).toEqual({
    why: 'It is no worktree that Flux made for this session, so it stays.',
  });
  expect(git.run).toHaveBeenCalledTimes(1);
});

test('one that cannot be put back keeps the others from nothing', async () => {
  const { top, places, git } = await world('');
  const [first, second] = [1, 2].map((term) => join(top, `${session}-${String(term)}`));
  const put = [first, second].map((folder = '') => {
    mkdirSync(folder);
    return { put: places.putAside(folder), was: folder };
  });
  // Somebody was there first.
  const left = () => [{ put: join(top, 'gone'), was: String(first) }, ...put.slice(1)];
  const its = { git, places: { ...places, left }, inTurn: inTurn() };
  await leaveWorktree.finish(its, () => true);
  expect(places.isThere(String(second))).toBe(true);
});

test('only a folder counts as one that was put aside', async () => {
  const { top, places } = await world('');
  const folder = join(top, `${session}-1`);
  mkdirSync(folder);
  const put = places.putAside(folder);
  writeFileSync(join(top, `.gone-${session}-2-${session}`), '');
  expect(places.left()).toEqual([{ put, was: folder }]);
});

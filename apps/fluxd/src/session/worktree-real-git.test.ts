import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { gitWorld, personsClone } from '../../test/git-world.ts';
import { readIn } from '../../test/read-in.ts';
import { say } from '../../test/running-agent.ts';
import { worktreeWorld } from '../../test/worktree-world.ts';

test('an agent that asks gets fresh code in a folder of its own, and the other stays as it is', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const main = personsClone(world, web);
  const before = world.git(main, 'rev-parse', 'HEAD');
  const commit = web.commit('two');
  const input = { repo: `https://${web.name}.git` };
  const { box, starts } = await worktreeWorld(
    [{ do: 'call', tool: 'flux_worktree', input }, say('I end my turn.')],
    { repos: world.open() },
  );
  const { session } = box.open('go');
  await box.turns(session, 2);
  const state = box.state(session);
  const folder = String(state?.folder);
  expect(state?.repo).toEqual({ remote: web.name, box: null, folder: null });
  expect(starts.map((start) => start.folder)).toEqual([box.folder, folder]);
  expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('two');
  expect(world.git(folder, 'rev-parse', String(state?.branch))).toBe(commit);
  expect(world.git(main, 'rev-parse', 'HEAD')).toBe(before);
  expect(readIn(box, session)[1]?.[0]).toContain(`the folder ${folder}, on the branch`);
});

test('a folder that is no repo is refused once it is looked at, and the reason is there', async () => {
  const world = await gitWorld();
  const folder = join(world.top, 'plain');
  mkdirSync(folder);
  const { box, starts } = await worktreeWorld(
    [{ do: 'call', tool: 'flux_worktree', input: { repo: folder } }],
    { repos: world.open() },
  );
  const { session } = box.open('go');
  await box.until(() => box.state(session)?.why === 'worktree_failed');
  expect(box.bodies('note', session)).toEqual([{ text: `There is no git repo in ${folder}.` }]);
  expect(starts).toHaveLength(1);
});

import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { gitWorld, personsClone } from '../../test/git-world.ts';
import { readIn } from '../../test/read-in.ts';
import { never, say } from '../../test/running-agent.ts';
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

test.each([
  ['a folder that is no repo', 'plain', undefined, 'There is no git repo in '],
  ['a branch that is not there', 'web', 'topic', 'The remote has no branch "topic". Nothing was'],
])('%s is refused in the turn that asks, and the agent goes on', async (_, name, branch, words) => {
  const world = await gitWorld();
  personsClone(world, world.filled('team/web'));
  const folder = join(world.top, name);
  mkdirSync(folder, { recursive: true });
  const { box, starts } = await worktreeWorld([say('I begin.'), { do: 'wait', until: never }], {
    repos: world.open(),
  });
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const answer = await starts[0]?.tools?.call('flux_worktree', { repo: folder, branch });
  expect(answer).toMatchObject({ failed: true });
  expect(answer?.text).toContain(words);
  expect(box.state(session)).toMatchObject({ afterTurn: null, doing: 'turn' });
});

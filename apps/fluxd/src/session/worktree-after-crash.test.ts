// @full-writes
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { echoAgent } from '../../test/echo-agent.ts';
import type { Remote } from '../../test/git-remotes.ts';
import type { GitWorld } from '../../test/git-world.ts';
import { gitWorld, personsClone } from '../../test/git-world.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { runningBox } from '../../test/running-box.ts';
import { wanted } from '../../test/wanted.ts';

interface Left extends GitWorld {
  web: Remote;
  session: string;
}

// What a fluxd leaves that was killed at some step, as it does each only after the one before, and how
// many checkouts there are once the next one has made up for it.
const steps: [string, number, (left: Left) => void | Promise<unknown>][] = [
  ['before it did anything', 2, () => {}],
  [
    'in the middle of the clone',
    2,
    ({ top, git }) => {
      git(top, 'init', '--quiet', `.fluxd-clone-${BOX}-11111111-2222-4333-8444-555555555555`);
    },
  ],
  [
    'after the clone',
    2,
    (left) => {
      personsClone(left, left.web);
    },
  ],
  [
    'in the middle of the worktree',
    2,
    (left) => {
      const { data, session } = left;
      const main = personsClone(left, left.web);
      const folder = join(
        data,
        'worktrees',
        `.making-${session}-11111111-2222-4333-8444-555555555555`,
      );
      mkdirSync(join(data, 'worktrees'));
      left.git(main, 'worktree', 'add', '--quiet', '--detach', '--lock', folder);
      writeFileSync(join(folder, 'half'), 'half');
    },
  ],
  [
    'before it was written that all is done',
    // Nobody knows whose the whole one is that it left: it stays.
    3,
    ({ open, web, session }) => open().worktree(wanted(web.name, { session })),
  ],
];

test.each(steps)('one that was killed %s is made up for by the next', async (_, count, leave) => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const { repos, asked, failed } = handRepos();
  const killed = await runningBox(echoAgent, { repos });
  const { session } = killed.open('hello', { repo: { remote: web.name } });
  await killed.until(() => asked.length === 1);
  const closing = killed.sessions.close();
  failed();
  await closing;
  await leave({ ...world, web, session: session.slice(BOX.length + 1) });
  const commit = web.commit('two');

  const next = await runningBox(echoAgent, { in: killed.folder, repos: world.open() });
  await next.turns(session, 1);
  const state = next.state(session);
  const folder = String(state?.folder);
  expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('two');
  expect(world.git(folder, 'rev-parse', String(state?.branch))).toBe(commit);
  expect(world.git(folder, 'status', '--porcelain')).toBe('');
  expect(state?.repo).toEqual({ remote: web.name, box: null, folder: null });
  // One clone, and nothing half made in it.
  const main = join(world.top, 'web');
  expect(world.git(main, 'worktree', 'list').split('\n')).toHaveLength(count);
  expect((await world.open().list()).repos).toHaveLength(1);
  expect(next.bodies('msg.agent', session)).toHaveLength(1);
});

// @full-writes
import { expect, test, vi } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { quickRepos } from '../../test/quick-repos.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Repos } from '../repos/open-repos.ts';
import { sessionLog } from './session-log.ts';

test('before any session runs, the folders that the log names are told from the others', async () => {
  const agent = scriptedAgent(() => []);
  const first = await runningBox(agent);
  const log = sessionLog({ box: BOX, log: first.store, now: () => 1000 }, `${BOX}-one`);
  first.store.append([
    log.change({ run: 'finished', doing: 'none', folder: '/data/worktrees/one-1', branch: 'a' }),
  ]);
  const told: boolean[] = [];
  const finish = vi.fn<Repos['finish']>((isNamed) => {
    // The data folder may be behind a link.
    told.push(isNamed('/link/worktrees/one-1'), isNamed('/data/worktrees/two-1'));
    return Promise.reject(new Error('made up'));
  });
  const next = await runningBox(agent, {
    in: first.folder,
    repos: { ...quickRepos('/a'), finish },
  });
  expect(told).toEqual([true, false]);
  await rounds();
  expect(next.troubles).toEqual([new Error('made up')]);
  // Not after a wake, when a removal may be under way.
  next.sessions.woke();
  next.sessions.look();
  expect(next.sessions.isTakenUp()).toBe(true);
  expect(finish).toHaveBeenCalledTimes(1);
});

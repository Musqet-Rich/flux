// @full-writes
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { besideLog } from '../test/beside-log.ts';
import { type HandGithub, handGithub, seenAs } from '../test/hand-github.ts';
import { hereWith } from '../test/here-with.ts';
import { type SessionsWorld, sessionsWorld } from '../test/sessions-world.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { runBox } from './run-box.ts';

const id = 'github.com/team/web#12';
const publishes = scriptedAgent(() => [
  { do: 'publish', address: 'https://github.com/team/web/pull/12' },
]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const running = async (
  { box, store }: SessionsWorld,
  github: HandGithub,
): Promise<() => Promise<void>> => {
  const folder = await tempFolder();
  const { end } = runBox({
    self: box.id,
    store,
    members: box.members,
    ...hereWith(publishes),
    reposFolder: folder,
    features: [],
    live: () => {},
    hasApp: () => false,
    ...besideLog(folder),
    github,
    now: () => 1000,
    warn: () => {},
    fault: (error) => {
      throw error;
    },
  });
  onTestFinished(end);
  return end;
};

test('what a session publishes is looked at within a minute, also by the next fluxd', async () => {
  const world = await sessionsWorld();
  const { store, order, opened } = world;
  const seen = () => store.values('session.state')[0]?.body.pullRequests;
  const hub = handGithub();
  store.append([order()[1]]);
  const end = await running(world, hub);
  await opened();
  await vi.waitFor(() => {
    expect(seen()).toEqual([{ id, state: 'open', waits: false }]);
  });
  expect(hub.asked).toEqual([]);
  hub.answers = { seen: new Map([[id, seenAs({ checks: 'running' })]]) };
  await vi.advanceTimersByTimeAsync(60_000);
  expect(hub.asked).toEqual([[id]]);
  expect(seen()).toMatchObject([{ title: 'Fix the clock', checks: 'running' }]);
  await end();
  expect(hub.isClosed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);

  const next = handGithub();
  next.answers = { seen: new Map([[id, seenAs({ state: 'merged' })]]) };
  await running(world, next);
  await opened();
  expect(next.asked).toEqual([[id]]);
  expect(seen()).toMatchObject([{ state: 'merged' }]);
});

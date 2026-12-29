import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { hereWith } from '../test/here-with.ts';
import { sessionsWorld } from '../test/sessions-world.ts';
import type { Agent } from './agent/agent.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import type { LogStore } from './log/log-store.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const minute = 60_000;

test('it looks every minute, also if nothing new is in the log, until it is closed', async () => {
  const { store, run, opened } = await sessionsWorld();
  const openCommands = vi.fn<LogStore['openCommands']>(store.openCommands);
  const close = run({ store: { ...store, openCommands } });
  await opened();
  openCommands.mockClear();
  await vi.advanceTimersByTimeAsync(minute - 1);
  expect(openCommands).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await opened();
  expect(openCommands).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(minute);
  await opened();
  expect(openCommands).toHaveBeenCalledTimes(2);
  await close();
  await vi.advanceTimersByTimeAsync(5 * minute);
  expect(openCommands).toHaveBeenCalledTimes(2);
});

test('the histories are renewed at the start and every six hours, and the agent is tried', async () => {
  const { store, run, order, opened } = await sessionsWorld();
  store.append([order()[1]]);
  const first = run();
  await opened();
  await first();
  const renewHistory = vi.fn<Agent['renewHistory']>(() => Promise.resolve());
  const agent = scriptedAgent(() => []);
  const check = vi.fn<Agent['check']>((env) => agent.check(env));
  const close = run(hereWith({ ...agent, renewHistory, check }));
  await opened();
  expect(renewHistory).toHaveBeenCalledTimes(1);
  expect(check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6 * 60 * minute);
  await opened();
  expect(renewHistory).toHaveBeenCalledTimes(2);
  expect(check).toHaveBeenCalledTimes(2);
  await close();
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(6 * 60 * minute);
  expect(renewHistory).toHaveBeenCalledTimes(2);
  expect(check).toHaveBeenCalledTimes(2);
});

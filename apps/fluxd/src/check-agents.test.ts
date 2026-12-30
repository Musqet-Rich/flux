import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Agent, AgentCheck } from './agent/agent.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { checkAgents } from './check-agents.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const hours = 60 * 60_000;
const good: AgentCheck = { usable: true, version: '1.2.3', tested: true };
const untested: AgentCheck = { ...good, tested: false };
const bad: AgentCheck = { usable: false, reason: 'It is too old.', where: '/bin/claude' };

interface Checking {
  readonly said: string[];
  readonly check: ReturnType<typeof vi.fn<Agent['check']>>;
  readonly end: () => Promise<void>;
}

const checking = (first: () => Promise<AgentCheck>): Checking => {
  const said: string[] = [];
  const check = vi.fn<Agent['check']>(first);
  const agent = { ...scriptedAgent(() => []), check };
  const end = checkAgents({
    agents: new Map([
      ['claude', { agent, ownModel: 'large' }],
      ['other', undefined],
    ]),
    env: { PATH: '/bin' },
    warn: (sentence) => {
      said.push(sentence);
    },
  });
  return { said, check, end };
};

test('says what is wrong with an agent, once, and again when it is something else', async () => {
  const { said, check, end } = checking(() => Promise.resolve(untested));
  expect(check).toHaveBeenCalledWith({ PATH: '/bin' });
  await vi.advanceTimersByTimeAsync(6 * hours);
  expect(check).toHaveBeenCalledTimes(2);
  expect(said).toEqual([expect.stringContaining('not tested with claude 1.2.3')]);
  check.mockResolvedValue(bad);
  await vi.advanceTimersByTimeAsync(6 * hours);
  expect(said[1]).toMatch(
    /^It is too old\. It is \/bin\/claude\. .* no turn starts with claude\.$/u,
  );
  check.mockResolvedValue(good);
  await vi.advanceTimersByTimeAsync(6 * hours);
  check.mockResolvedValue(bad);
  await vi.advanceTimersByTimeAsync(6 * hours);
  expect(said).toHaveLength(3);
  await end();
  check.mockClear();
  await vi.advanceTimersByTimeAsync(12 * hours);
  expect(check).not.toHaveBeenCalled();
});

test('one that cannot be used is looked at again every few minutes, until it can be', async () => {
  const { check, end } = checking(() => Promise.resolve(bad));
  const minutes = 60_000;
  await vi.advanceTimersByTimeAsync(10 * minutes);
  expect(check).toHaveBeenCalledTimes(3);
  check.mockResolvedValue(good);
  await vi.advanceTimersByTimeAsync(5 * minutes);
  expect(check).toHaveBeenCalledTimes(4);
  await vi.advanceTimersByTimeAsync(5 * hours);
  expect(check).toHaveBeenCalledTimes(4);
  await end();
});

test('a slow check is not started twice, and the end waits for it', async () => {
  const slow = Promise.withResolvers<AgentCheck>();
  const { check, end, said } = checking(() => slow.promise);
  await vi.advanceTimersByTimeAsync(12 * hours);
  expect(check).toHaveBeenCalledTimes(1);
  let isOver = false;
  const ending = (async (): Promise<void> => {
    await end();
    isOver = true;
  })();
  await vi.advanceTimersByTimeAsync(0);
  expect(isOver).toBe(false);
  // Given up, which says nothing of the agent.
  slow.resolve(bad);
  await ending;
  expect(isOver).toBe(true);
  expect(said).toEqual([]);
});

test('one that goes wrong is tried again', async () => {
  const { said, check, end } = checking(() => Promise.reject(new TypeError('made up')));
  await vi.advanceTimersByTimeAsync(6 * hours);
  expect(check).toHaveBeenCalledTimes(2);
  expect(said).toEqual([]);
  await end();
});

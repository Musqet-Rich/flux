import { expect, test, vi } from 'vitest';

import type { Agent, AgentCheck } from './agent.ts';
import { AgentUnusableError } from './agent-unusable-error.ts';
import { onlyUsable } from './only-usable.ts';
import { scriptedAgent } from './scripted-agent.ts';

const good: AgentCheck = { usable: true, version: '1.0.0', tested: true };
const bad: AgentCheck = { usable: false, reason: 'It is too old.' };
const env = { PATH: '/bin' };
const place = { env, folder: '/' };

const watched = (): {
  agent: Agent;
  check: ReturnType<typeof vi.fn<Agent['check']>>;
  signIn: ReturnType<typeof vi.fn<Agent['signIn']>>;
  // Another program is there from now on.
  update: () => void;
} => {
  const scripted = scriptedAgent(() => []);
  const check = vi.fn<Agent['check']>(() => Promise.resolve(good));
  const signIn = vi.fn<Agent['signIn']>(scripted.signIn);
  let version = 1;
  const update = (): void => {
    version += 1;
  };
  const agent = onlyUsable({ ...scripted, check, signIn }, () => String(version));
  return { agent, check, signIn, update };
};

test('a good one is checked once, before it is first asked who pays', async () => {
  const { agent, check, signIn } = watched();
  await agent.signIn(place);
  await agent.signIn(place);
  expect(check.mock.calls).toEqual([[env]]);
  expect(signIn).toHaveBeenCalledTimes(2);
});

test('a bad one is not asked, says why, and is checked again until it is good', async () => {
  const { agent, check, signIn } = watched();
  check.mockResolvedValue(bad);
  await expect(agent.signIn(place)).rejects.toThrow(new AgentUnusableError(bad.reason));
  await expect(agent.signIn(place)).rejects.toThrow(AgentUnusableError);
  expect(check).toHaveBeenCalledTimes(2);
  expect(signIn).not.toHaveBeenCalled();
  check.mockResolvedValue(good);
  await agent.signIn(place);
  expect(signIn).toHaveBeenCalledTimes(1);
});

test('one check does for all that wait for it, and its answer counts for all', async () => {
  const { agent, check, signIn } = watched();
  const slow = Promise.withResolvers<AgentCheck>();
  check.mockReturnValueOnce(slow.promise);
  const first = agent.check(env);
  const asked = [agent.signIn(place), agent.signIn(place)];
  slow.resolve(bad);
  expect(await first).toEqual(bad);
  const ends = await Promise.allSettled(asked);
  expect(ends.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
  expect(check).toHaveBeenCalledTimes(1);
  expect(signIn).not.toHaveBeenCalled();
});

test('one that a later check finds bad gets no more turns', async () => {
  const { agent, check } = watched();
  await agent.signIn(place);
  check.mockResolvedValue(bad);
  await agent.check(env);
  await expect(agent.signIn(place)).rejects.toThrow(AgentUnusableError);
});

test('while a later check of a good one runs, nobody goes by the one before', async () => {
  const { agent, check, signIn } = watched();
  await agent.check(env);
  const slow = Promise.withResolvers<AgentCheck>();
  check.mockReturnValueOnce(slow.promise);
  const later = agent.check(env);
  const asked = agent.signIn(place);
  slow.resolve(bad);
  await later;
  await expect(asked).rejects.toThrow(AgentUnusableError);
  expect(signIn).not.toHaveBeenCalled();
});

test('a check that goes wrong is no yes, and the next look tries it anew', async () => {
  const { agent, check, signIn } = watched();
  check.mockRejectedValueOnce(new TypeError('made up'));
  await expect(agent.signIn(place)).rejects.toThrow('made up');
  expect(signIn).not.toHaveBeenCalled();
  await agent.signIn(place);
  expect(signIn).toHaveBeenCalledTimes(1);
});

test('one that was updated is checked before its next turn, and only once', async () => {
  const { agent, check, signIn, update } = watched();
  await agent.signIn(place);
  update();
  await agent.signIn(place);
  await agent.signIn(place);
  expect(check).toHaveBeenCalledTimes(2);
  update();
  check.mockResolvedValue(bad);
  await expect(agent.signIn(place)).rejects.toThrow(AgentUnusableError);
  expect(signIn).toHaveBeenCalledTimes(3);
});

test('a check of the one before an update does not count for the one after it', async () => {
  const { agent, check, update } = watched();
  const slow = Promise.withResolvers<AgentCheck>();
  check.mockReturnValueOnce(slow.promise);
  const first = agent.check(env);
  update();
  slow.resolve(good);
  await first;
  await agent.signIn(place);
  expect(check).toHaveBeenCalledTimes(2);
});

test('a turn that waits for a check does not go to one that took its place meanwhile', async () => {
  const { agent, check, signIn, update } = watched();
  const slow = Promise.withResolvers<AgentCheck>();
  check.mockReturnValueOnce(slow.promise).mockResolvedValue(bad);
  const asked = agent.signIn(place);
  update();
  slow.resolve(good);
  await expect(asked).rejects.toThrow(AgentUnusableError);
  expect(check).toHaveBeenCalledTimes(2);
  expect(signIn).not.toHaveBeenCalled();
});

test('after a later check that went wrong, the yes of the one before does not count', async () => {
  const { agent, check } = watched();
  await agent.signIn(place);
  check.mockRejectedValueOnce(new TypeError('made up'));
  await expect(agent.check(env)).rejects.toThrow('made up');
  await agent.signIn(place);
  expect(check).toHaveBeenCalledTimes(3);
});

test('one is not asked how to sign in either until it is usable, and one that cannot has no way', async () => {
  const command = { program: 'x', args: [], env: {}, asks: /a/u, asksAgain: /b/u };
  const logIn = vi.fn<NonNullable<Agent['logIn']>>(() =>
    Promise.resolve({
      ...command,
      started: () => Promise.resolve(),
      undo: () => Promise.resolve(true),
    }),
  );
  const check = vi.fn<Agent['check']>(() => Promise.resolve(bad));
  const agent = onlyUsable({ ...scriptedAgent(() => []), check, logIn });
  const there = { ...place, accountFolder: '/new' };
  await expect(agent.logIn?.(there)).rejects.toThrow(AgentUnusableError);
  expect(logIn).not.toHaveBeenCalled();
  check.mockResolvedValue(good);
  expect(await agent.logIn?.(there)).toMatchObject(command);
  expect(logIn.mock.calls).toEqual([[there]]);
  expect(onlyUsable(scriptedAgent(() => []))).not.toHaveProperty('logIn');
});

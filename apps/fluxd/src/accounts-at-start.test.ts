// @full-writes
import { setImmediate as round } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';

import { hereWith } from '../test/here-with.ts';
import { sessionsWorld } from '../test/sessions-world.ts';
import { signIns } from '../test/sign-ins.ts';
import { watchedAgent } from '../test/watched-agent.ts';
import type { Agent, SignInFound } from './agent/agent.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { LogStore } from './log/log-store.ts';

const scripted = scriptedAgent(() => []);
const found = Promise.resolve<SignInFound>(signIns.subscription);

const full = (): never => {
  throw new DiskFullError(new Error('made up'));
};

test('a box looks once at its start, starts no turn, and has it in the log', async () => {
  const { store, run, opened } = await sessionsWorld();
  const { watched, starts } = watchedAgent(scripted);
  const signIn = vi.fn<Agent['signIn']>(() => found);
  run(hereWith({ ...watched, signIn }));
  await opened();
  expect(store.values('account.using')).toHaveLength(1);
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(starts).toEqual([]);
});

test('without an agent nothing is looked at', async () => {
  const { store, run, opened, warnings } = await sessionsWorld();
  run({ agents: new Map([['claude', undefined]]) });
  await opened();
  expect(store.values('account')).toEqual([]);
  expect(warnings).toEqual([]);
});

test('commands do not wait for it, and nothing is written once the box ends', async () => {
  const { store, run, order, opened } = await sessionsWorld();
  const slow = Promise.withResolvers<SignInFound>();
  const close = run(hereWith({ ...scripted, signIn: () => slow.promise }));
  store.append([order()[1]]);
  expect(await opened()).toHaveLength(1);
  const closing = close();
  slow.resolve(await found);
  await closing;
  expect(store.values('account')).toEqual([]);
});

test('a full disk is said, and nothing else goes wrong', async () => {
  const { store, run, opened, warnings } = await sessionsWorld();
  run({ ...hereWith({ ...scripted, signIn: () => found }), store: { ...store, append: full } });
  await opened();
  expect(warnings).toEqual([expect.stringMatching(/^the disk is full/u)]);
});

test('when nothing is news, nothing is written', async () => {
  const { store, run, opened } = await sessionsWorld();
  const append = vi.fn<LogStore['append']>(store.append);
  run({
    ...hereWith({ ...scripted, signIn: () => Promise.resolve(signIns.nobody) }),
    store: { ...store, append },
  });
  await opened();
  expect(append).not.toHaveBeenCalled();
});

test('the box has ended only once the look is over', async () => {
  const { run } = await sessionsWorld();
  const slow = Promise.withResolvers<SignInFound>();
  const close = run(hereWith({ ...scripted, signIn: () => slow.promise }));
  const ended = vi.fn<() => void>();
  const closing = close().then(ended);
  await round();
  expect(ended).not.toHaveBeenCalled();
  slow.resolve(await found);
  await closing;
  expect(ended).toHaveBeenCalledTimes(1);
});

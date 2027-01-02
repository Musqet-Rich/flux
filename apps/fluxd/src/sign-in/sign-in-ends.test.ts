import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { isAlive } from '../../test/open-app.ts';
import { says, signedIn, signingAgent } from '../../test/pretend-log-in.ts';
import { signInWorld } from '../../test/sign-in-world.ts';
import { AgentUnusableError } from '../agent/agent-unusable-error.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { SignInFound } from '../agent/agent.ts';

const account = {
  id: 'o/p@example.invalid/subscription',
  name: 'p@example.invalid',
  type: 'subscription',
};

test('one that comes to nothing leaves no folder, and another can begin', async () => {
  const world = await signInWorld();
  const { phone, laptop, accounts } = world;
  const id = await world.begun();
  expect(accounts()).toHaveLength(1);
  expect(await world.ask(phone, 'signin.code', { id, code: 'wrong#1' })).toBe('refused');
  expect(accounts()).toEqual([]);
  expect(await world.ask(phone, 'signin.code', { id, code: 'good#1' })).toBe('refused');
  expect(await world.begun(laptop)).not.toBe(id);
});

test('its app cancels it, and can begin another at once', async () => {
  const world = await signInWorld();
  const { phone, accounts } = world;
  const first = await world.begun();
  const old = accounts();
  expect(await world.ask(phone, 'signin.cancel', { id: first })).toEqual({});
  const second = await world.begun();
  expect(second).not.toBe(first);
  await vi.waitFor(() => {
    expect(accounts()).toHaveLength(1);
  });
  expect(accounts()).not.toEqual(old);
  expect(await world.ask(phone, 'signin.code', { id: second, code: 'good#1' })).toEqual({
    account,
  });
  // Too late, and fine.
  expect(await world.ask(phone, 'signin.cancel', { id: second })).toEqual({});
  expect(accounts()).toHaveLength(1);
});

test('it is given up after its time', async () => {
  const world = await signInWorld(signingAgent(), { whole: 300 });
  const { phone, accounts } = world;
  const id = await world.begun();
  await vi.waitFor(() => {
    expect(accounts()).toEqual([]);
  });
  expect(await world.ask(phone, 'signin.now', {})).toEqual({});
  expect(await world.ask(phone, 'signin.code', { id, code: 'good#1' })).toBe('timed_out');
});

test('it ends with its app, once that is removed', async () => {
  const world = await signInWorld();
  const { members, phone, laptop, accounts } = world;
  await world.begun();
  members.remove(phone);
  expect(await world.ask(phone, 'signin.now', {})).toBe('not_allowed');
  await vi.waitFor(() => {
    expect(accounts()).toEqual([]);
  });
  expect(await world.begun(laptop)).toBeTypeOf('string');
});

test('closing the desk leaves no process and no folder', async () => {
  const folders: string[] = [];
  const script = `echo $$ > pid\ntrap '' TERM\n${says()}`;
  const world = await signInWorld(signingAgent(script, signedIn, folders));
  await world.begun();
  const number = Number(readFileSync(join(String(folders[0]), 'pid'), 'utf8'));
  expect(number).toBeGreaterThan(1);
  expect(isAlive(number)).toBe(true);
  await world.desk.close();
  expect(isAlive(number)).toBe(false);
  expect(world.accounts()).toEqual([]);
});

// What it keeps outside of the folder would be found by nobody.
test.each([
  // As it does too if it cannot read where it keeps that.
  ['the agent says that nobody is', { pays: 'nobody', others: [] }],
  ['the agent does not say', 'no answer'],
  [
    'it cannot be told who it is',
    { pays: 'subscription', account: { pays: 'subscription' }, others: [] },
  ],
] as const)('the folder of somebody who was signed in stays if %s', async (_, found) => {
  const world = await signInWorld(signingAgent(says(), found));
  const id = await world.begun();
  expect(await world.ask(world.phone, 'signin.code', { id, code: 'good#1' })).toBe('not_saved');
  expect(world.accounts()).toHaveLength(1);
});

test('an agent that does not say at first who it is gets asked once more', async () => {
  const signIn = vi
    .fn<() => Promise<SignInFound>>(() => Promise.resolve(signedIn))
    .mockRejectedValueOnce(new TypeError('too slow'));
  const world = await signInWorld({ ...signingAgent(), signIn });
  const id = await world.begun();
  expect(await world.ask(world.phone, 'signin.code', { id, code: 'good#1' })).toEqual({ account });
  expect(signIn).toHaveBeenCalledTimes(2);
});

test('if fluxd ends while the agent is asked who it is, the sign-in stays', async () => {
  const slow = Promise.withResolvers<SignInFound>();
  const signIn = vi.fn<() => Promise<SignInFound>>(() => slow.promise);
  const undo = vi.fn<(folder: string) => boolean>(() => true);
  const world = await signInWorld({ ...signingAgent(says(), signedIn, [], undo), signIn });
  const id = await world.begun();
  const end = world.ask(world.phone, 'signin.code', { id, code: 'good#1' });
  await vi.waitFor(() => {
    expect(signIn).toHaveBeenCalled();
  });
  await world.desk.close();
  signIn.mockRejectedValue(new TypeError('the agent ends'));
  slow.reject(new TypeError('the agent ends'));
  expect(await end).toBe('not_saved');
  expect(world.accounts()).toHaveLength(1);
  expect(undo).not.toHaveBeenCalled();
});

// It has put the sign-in where it keeps it, and has not ended yet.
const saves = `read -r code; echo x > saved; exec sleep 1000`;

test.each([
  ['cancelled', 'goes once they are signed out', true, 0],
  ['cancelled', 'stays if that fails', false, 1],
  ['closed', 'goes once they are signed out', true, 0],
] as const)('%s right after somebody was signed in: the folder %s', async (...how) => {
  const [end, , isOut, left] = how;
  const folders: string[] = [];
  const undo = vi.fn<(folder: string) => boolean>(() => isOut);
  const world = await signInWorld(signingAgent(says(undefined, saves), signedIn, folders, undo));
  const { ask, phone, desk, accounts } = world;
  const id = await world.begun();
  const told = ask(phone, 'signin.code', { id, code: 'good#1' });
  await vi.waitFor(() => {
    expect(existsSync(join(String(folders[0]), 'saved'))).toBe(true);
  });
  const ends = {
    cancelled: () => ask(phone, 'signin.cancel', { id }),
    closed: () => desk.close(),
  };
  await ends[end]();
  expect(await told).toBe('not_found');
  expect(undo.mock.calls).toEqual([folders]);
  expect(accounts()).toHaveLength(left);
});

test('a command with a code is not killed at once, so that it can let go of what it holds', async () => {
  const folders: string[] = [];
  const holds = `trap 'echo x > let-go; exit 1' TERM\nread -r code; echo x > saved; sleep 1000 & wait`;
  const agent = signingAgent(says(undefined, holds), signedIn, folders, () => false);
  const world = await signInWorld(agent);
  const id = await world.begun();
  const told = world.ask(world.phone, 'signin.code', { id, code: 'good#1' });
  const isThere = (name: string): boolean => existsSync(join(String(folders[0]), name));
  await vi.waitFor(() => {
    expect(isThere('saved')).toBe(true);
  });
  await world.desk.close();
  await told;
  expect(isThere('let-go')).toBe(true);
});

test('nobody is signed out if no code was given', async () => {
  const undo = vi.fn<(folder: string) => boolean>(() => false);
  const world = await signInWorld(signingAgent(says(), signedIn, [], undo));
  await world.begun();
  await world.desk.close();
  expect(undo).not.toHaveBeenCalled();
  expect(world.accounts()).toEqual([]);
});

test.each([
  ['there is none', null, 'no_agent'],
  ['it has no such command', scriptedAgent(() => []), 'no_agent'],
  [
    'it cannot be used',
    { ...signingAgent(), logIn: () => Promise.reject(new AgentUnusableError('too old')) },
    'no_agent',
  ],
  [
    'it goes wrong',
    { ...signingAgent(), logIn: () => Promise.reject(new TypeError('x')) },
    'failed',
  ],
  [
    'it gives another link',
    signingAgent(says('https://example.invalid/oauth/authorize?a')),
    'bad_link',
  ],
])('no sign-in begins with an agent if %s', async (_, agent, why) => {
  const world = await signInWorld(agent);
  expect(await world.ask(world.phone, 'signin.begin', {})).toBe(why);
  await vi.waitFor(() => {
    expect(world.accounts()).toEqual([]);
  });
});

import { commands } from '@flux/protocol';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { person } from '../../test/people.ts';
import { link } from '../../test/pretend-log-in.ts';
import { signInWorld } from '../../test/sign-in-world.ts';
import { signInLimits } from './sign-in-limits.ts';

const account = {
  id: 'o/p@example.invalid/subscription',
  name: 'p@example.invalid',
  type: 'subscription',
};

test('an app gets the link, hands in the code and hears who is signed in', async () => {
  const world = await signInWorld();
  const { phone, accounts, folder } = world;
  const waits = await world.ask(phone, 'signin.begin', {});
  expect(waits).toEqual({ id: expect.any(String), link, until: 1000 + signInLimits.whole });
  const id = await world.begun();
  expect(await world.ask(phone, 'signin.code', { id, code: 'good#1' })).toEqual({ account });
  expect(accounts()).toHaveLength(1);
  expect(statSync(join(folder, 'accounts', String(accounts()[0]))).mode % 0o1000).toBe(0o700);
  // The answer may have been lost on its way.
  expect(await world.ask(phone, 'signin.code', { id, code: 'good#1' })).toEqual({ account });
  expect(await world.ask(phone, 'signin.now', {})).toEqual({});
});

test('nobody but a paired app can ask any of it', async () => {
  const world = await signInWorld();
  const { members, session, box } = world;
  const [full, limited, stranger] = [await person(), await person(), await person()];
  await members.add({ key: full.key, type: 'full', name: undefined });
  await members.add({ key: limited.key, type: 'limited', name: undefined });
  const id = await world.begun();
  // An agent is at most somebody with the id of its session, or of its box.
  const others = [full.id, limited.id, stranger.id, session, box];
  const answers = await Promise.all(
    others.flatMap((who) => [
      world.ask(who, 'signin.begin', {}),
      world.ask(who, 'signin.now', {}),
      world.ask(who, 'signin.code', { id, code: 'good#1' }),
      world.ask(who, 'signin.cancel', { id }),
    ]),
  );
  expect(answers).toHaveLength(20);
  expect(new Set(answers)).toEqual(new Set(['not_allowed']));
  expect(await world.ask(world.phone, 'signin.now', {})).toMatchObject({ id });
});

test('there is one at a time, which its own app finds again and no other', async () => {
  const world = await signInWorld();
  const { phone, laptop } = world;
  const [id, again] = await Promise.all([world.begun(), world.begun()]);
  expect(again).toBe(id);
  expect(await world.ask(phone, 'signin.now', {})).toMatchObject({ id, link });
  expect(await world.ask(laptop, 'signin.begin', {})).toBe('busy');
  expect(await world.ask(laptop, 'signin.now', {})).toBe('busy');
  expect(await world.ask(laptop, 'signin.code', { id, code: 'good#1' })).toBe('not_found');
  expect(await world.ask(laptop, 'signin.cancel', { id })).toBe('not_found');
  expect(await world.ask(phone, 'signin.now', {})).toMatchObject({ id });
});

test('what is no code never gets to the command, and it waits on', async () => {
  const world = await signInWorld();
  const id = await world.begun();
  const give = (code: string) => world.ask(world.phone, 'signin.code', { id, code });
  const bad = ['wrong', 'wrong#1\n', 'wrong#1\ngood#1', `wrong#${'x'.repeat(5000)}`, 'short#1'];
  expect(await Promise.all(bad.map((code) => give(code)))).toEqual(bad.map(() => 'bad_code'));
  expect(await give('good#1')).toEqual({ account });
});

test('a code that is given twice at once counts once', async () => {
  const world = await signInWorld();
  const id = await world.begun();
  const give = () => world.ask(world.phone, 'signin.code', { id, code: 'good#1' });
  expect(await Promise.all([give(), give()])).toEqual([{ account }, { account }]);
  expect(world.accounts()).toHaveLength(1);
});

test('no command does any of it, as what an agent asks for is one', () => {
  expect(commands.all.filter((name) => /sign/u.test(name))).toEqual([]);
});

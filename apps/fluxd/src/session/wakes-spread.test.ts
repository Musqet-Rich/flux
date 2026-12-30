import { expect, test } from 'vitest';

import type { SignInFound } from '../agent/agent.ts';
import { type GivingWorld, givingWorld, minute, second } from '../../test/giving-world.ts';
import { rounds } from '../../test/rounds.ts';
import { signIns } from '../../test/sign-ins.ts';

// Many managers can be due at one moment. They do not all start at once then, each in its own part of a
// minute. No other wake is held up by that.

const leads = ['web', 'relay', 'docs', 'login', 'phone', 'notes', 'search', 'push'];

const many = async (): Promise<{
  world: GivingWorld;
  all: string[];
}> => {
  const world = await givingWorld();
  const all = leads.map((name) => {
    const lead = world.add(name, 'director');
    const builder = world.add(`${name} builder`, lead);
    world.state(lead);
    world.state(builder);
    return lead;
  });
  return { world, all };
};

const reportsOfAll = ({ report, row }: GivingWorld, all: readonly string[], id: string): void => {
  for (const [at, lead] of all.entries())
    report(`${id}-${String(at)}`, {}, `${row(lead).session}-builder`);
};

// How many of them were given one, at each look of so many.
const startedInTime = async (
  world: GivingWorld,
  all: readonly string[],
  looks: number,
): Promise<number[]> => {
  if (looks === 0) return [];
  await rounds(20);
  const started = all.filter((lead) => world.wakes(lead).length > 0).length;
  world.pass(5 * second);
  return [started, ...(await startedInTime(world, all, looks - 1))];
};

const signInOf = ({ isOut }: { readonly isOut: boolean }): SignInFound =>
  isOut ? signIns.nobody : signIns.subscription;

test('after a start they are spread over a minute, by the ids of the sessions', async () => {
  const { world, all } = await many();
  const { pass, again } = world;
  reportsOfAll(world, all, 'one');
  await world.box().sessions.close();
  pass(minute);
  await again();
  const started = await startedInTime(world, all, 13);
  await Promise.all(all.map((lead) => world.woken(1, lead)));
  expect(started[0]).toBeLessThan(3);
  expect(new Set(started).size).toBeGreaterThan(3);
  expect(all.flatMap((lead) => world.wakes(lead))).toHaveLength(all.length);
});

test('an ordinary wake is not held up, not even in the minute after a start', async () => {
  const { world, all } = await many();
  const { pass, again } = world;
  await again();
  pass(second);
  reportsOfAll(world, all, 'one');
  pass(5 * second);
  await Promise.all(all.map((lead) => world.woken(1, lead)));
  expect(all.flatMap((lead) => world.wakes(lead))).toHaveLength(all.length);
});

test('without an account it waits for that, and is spread as well once it comes', async () => {
  const account = { isOut: true };
  const world = await givingWorld({
    signIn: () => signInOf(account),
  });
  const { box, lead, report, pass, wakes, woken } = world;
  report('one');
  pass(5 * second);
  await box().until(() => box().state(lead)?.run === 'waiting_for_account');
  expect(wakes()).toEqual([]);
  account.isOut = false;
  // The next look, and then its part of the minute.
  pass(5 * minute);
  await rounds(20);
  expect(wakes()).toEqual([]);
  pass(minute);
  await woken(1);
  expect(wakes()).toMatchObject([{ status: 'given', reports: [{ id: 'one' }] }]);
});

test('without an account the operator does not wait for that minute', async () => {
  const account = { isOut: true };
  const world = await givingWorld({
    signIn: () => signInOf(account),
  });
  const { box, lead, report, pass } = world;
  report('one');
  pass(5 * second);
  await box().until(() => box().state(lead)?.run === 'waiting_for_account');
  account.isOut = false;
  box().send(lead, 'hello');
  await box().turns(lead, 1);
  expect(world.read).toEqual([expect.stringMatching(/hello$/u)]);
});

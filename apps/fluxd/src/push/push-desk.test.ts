// @full-writes
import { expect, test } from 'vitest';

import { TURN } from '../../test/desk-in.ts';
import { person } from '../../test/people.ts';
import { type PushWorld, pushWorld } from '../../test/push-world.ts';
import { renameIn } from '../../test/rename-in.ts';

const minute = 60_000;
const needsYou = { run: 'needs_you', why: 'question' } as const;
const another = '6d0f1c2e-7a4b-4c3d-8e9f-0a1b2c3d4e5f';

test('tells each phone once that a session needs its person', async () => {
  const world = await pushWorld();
  const [one, two] = [await world.phone(), await world.phone()];
  const session = world.at().begin('Mend the gate');
  world.at().state(session, needsYou);
  await world.round();
  await world.round();
  const notice = {
    title: 'Mend the gate',
    text: 'It asks you something.',
    tag: `${session}/${TURN}`,
    session,
  };
  expect([world.got(one), world.got(two)]).toEqual([[notice], [notice]]);
  const sizes = new Set(world.posts.map(({ body }) => body.length));
  expect(sizes).toEqual(new Set([2048 + 1 + 16 + 86]));
});

test('a new name for a session is no news, and the next notification has it', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  const session = world.at().begin('Mend the gate');
  world.at().state(session, needsYou);
  await world.round();
  renameIn(world.at().store, session, 'The gate');
  await world.round();
  expect(world.got(phone)).toHaveLength(1);
  const turn = { id: another, openedBy: 'message', how: 'finished' } as const;
  world.at().state(session, { ...needsYou, turn });
  await world.round();
  expect(world.got(phone).map(({ title }) => title)).toEqual(['Mend the gate', 'The gate']);
});

test('another word about the same state is no news, and the next turn is', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  const session = world.at().begin('One');
  const since = world.now();
  world.at().state(session, { ...needsYou, since });
  await world.round();
  world.at().state(session, { ...needsYou, since, context: 5 });
  await world.round();
  expect(world.got(phone)).toHaveLength(1);
  world.at().state(session, { run: 'working' });
  await world.round();
  world.at().state(session, {
    ...needsYou,
    turn: { id: another, openedBy: 'message', how: 'finished' },
  });
  await world.round();
  expect(world.got(phone).map(({ tag }) => tag)).toEqual([
    `${session}/${TURN}`,
    `${session}/${another}`,
  ]);
});

test('waits a moment for an app that shows it, and says nothing if it was seen', async () => {
  const world = await pushWorld();
  await world.phone();
  const session = world.at().begin('One');
  world.at().state(session, needsYou);
  await world.round(4999);
  expect(world.posts).toEqual([]);
  const body = { name: 'seen', value: TURN } as const;
  world.at().store.append([{ kind: 'session.mark', session, body }]);
  await world.round();
  expect(world.posts).toEqual([]);
});

test('what is over by the time it is due is not told', async () => {
  const world = await pushWorld();
  await world.phone();
  const session = world.at().begin('One');
  world.at().state(session, needsYou);
  world.at().desk.see();
  world.pass(3000);
  world.at().state(session, { run: 'working' });
  await world.round();
  expect(world.posts).toEqual([]);
});

test('what this box learns of more than ten minutes late is not told', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  const [old, recent] = [world.at().begin('Old'), world.at().begin('Recent')];
  world.at().state(old, needsYou);
  world.pass(1);
  world.at().state(recent, needsYou);
  world.pass(10 * minute);
  await world.round();
  expect(world.got(phone).map(({ title }) => title)).toEqual(['Recent']);
});

test('what needs a person in quiet hours is told when they are over, unless it is settled', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  world.set({ 'needs-you': true, done: true, 'muted-until': world.now() + 60 * minute });
  const { begin, state } = world.at();
  const [waits, over] = [begin('Waits'), begin('Over')];
  state(waits, needsYou);
  state(over, needsYou);
  state(begin('Done'), {});
  await world.round();
  await world.round(30 * minute);
  expect(world.posts).toEqual([]);
  state(over, { run: 'working' });
  await world.round(30 * minute);
  expect(world.got(phone).map(({ title }) => title)).toEqual(['Waits']);
});

test('tries again a few times when the service says later, and then no more', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  world.answer({ came: 'later' });
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  await world.round(minute / 2 - 1);
  expect(world.posts).toHaveLength(1);
  await world.round(1);
  expect(world.posts).toHaveLength(2);
  await world.round(2 * minute);
  await world.round(8 * minute);
  expect(world.posts).toHaveLength(4);
  await world.round(60 * minute);
  expect(world.posts).toHaveLength(4);
  expect(new Set(world.got(phone).map(({ tag }) => tag)).size).toBe(1);
  expect(world.at().file.next()).toBeUndefined();
});

test('keeps to the time that the service asks for, up to an hour', async () => {
  const world = await pushWorld();
  await world.phone();
  world.answer({ came: 'later', after: 20 * minute });
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  await world.round(19 * minute);
  expect(world.posts).toHaveLength(1);
  world.answer({ came: 'later', after: 1000 * minute });
  await world.round(minute);
  expect(world.posts).toHaveLength(2);
  await world.round(60 * minute);
  expect(world.posts).toHaveLength(3);
});

test('is not tried again once it is seen', async () => {
  const world = await pushWorld();
  await world.phone();
  world.answer({ came: 'later' });
  const session = world.at().begin('One');
  world.at().state(session, needsYou);
  await world.round();
  const body = { name: 'seen', value: TURN } as const;
  world.at().store.append([{ kind: 'session.mark', session, body }]);
  await world.round();
  expect(world.posts).toHaveLength(1);
});

test('an address that is gone is taken off the list, and one that signed up anew is not', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  world.answer({ came: 'gone' });
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  const { targets } = world.at();
  expect([...targets.goals()]).toEqual([]);
  world.signUp({ ...phone, endpoint: 'https://push.example.net/new' });
  targets.gone(phone.id, phone.endpoint);
  expect([...targets.goals().keys()]).toEqual([phone.id]);
});

const add = async (world: PushWorld, type: 'full' | 'limited'): Promise<string> => {
  const { id, key } = await person();
  await world.at().box.members.add({ key, type, name: undefined });
  return id;
};

test('after a full box is removed there is a new key, and only who signs up with it is told', async () => {
  const world = await pushWorld();
  const [stays, waits] = [await world.phone(), await world.phone()];
  const { targets, box } = world.at();
  const before = targets.key();
  box.members.remove(await add(world, 'full'));
  await world.round();
  const after = targets.key();
  expect(after?.public).not.toBe(before?.public);
  expect([...targets.goals()]).toEqual([]);
  world.signUp(stays);
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  expect([world.got(stays).length, world.got(waits).length]).toEqual([1, 0]);
  await world.restart();
  await world.round();
  expect(world.at().targets.key()).toEqual(after);
});

test('after a phone or a limited box is removed the others are told as before, and it is not', async () => {
  const world = await pushWorld();
  const [stays, lost] = [await world.phone(), await world.phone()];
  const { targets, box } = world.at();
  const before = targets.key();
  box.members.remove([lost.id, await add(world, 'limited')]);
  await world.round();
  expect(targets.key()).toEqual(before);
  world.signUp(lost);
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  expect([world.got(stays).length, world.got(lost).length]).toEqual([1, 0]);
});

test('a restart sends nothing twice, and does what was still to do', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  world.at().state(world.at().begin('Sent'), needsYou);
  await world.round();
  world.at().state(world.at().begin('Noticed'), needsYou);
  world.at().desk.see();
  world.at().state(world.at().begin('Not noticed'), needsYou);
  await world.restart();
  await world.round();
  await world.round();
  const titles = world.got(phone).map(({ title }) => title);
  expect(titles.toSorted()).toEqual(['Not noticed', 'Noticed', 'Sent']);
});

test('a try that quiet hours hold back is made when they are over', async () => {
  const world = await pushWorld();
  await world.phone();
  world.answer({ came: 'later' });
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  world.set({ 'needs-you': true, 'muted-until': world.now() + 30 * minute });
  await world.round(29 * minute);
  expect(world.posts).toHaveLength(1);
  await world.round();
  expect(world.posts).toHaveLength(2);
});

test('is given up as well if fluxd was killed during each try', async () => {
  const world = await pushWorld();
  const { id: app } = await world.phone();
  const session = world.at().begin('One');
  const one = { session, since: world.now() };
  world.at().state(session, needsYou);
  const { file, desk } = world.at();
  desk.see();
  file.settle(one, [app], world.now());
  for (let tries = 0; tries < 4; tries += 1)
    file.begin({ ...one, app, tries, unreached: null }, world.now());
  await world.round();
  expect(world.posts).toEqual([]);
  expect(file.next()).toBeUndefined();
});

test('something else that it needs is told, also if what it needed before was seen', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  const session = world.at().begin('One');
  const since = world.now();
  world.at().state(session, { ...needsYou, since });
  await world.round();
  world.at().store.append([{ kind: 'session.mark', session, body: { name: 'seen', value: TURN } }]);
  // The answer cannot be given to the agent, and no turn came in between.
  world.at().state(session, { run: 'needs_you', why: 'sign_in', since });
  await world.round();
  await world.round();
  expect(world.got(phone).map(({ text }) => text)).toEqual([
    'It asks you something.',
    'A sign-in needs your yes or no.',
  ]);
});

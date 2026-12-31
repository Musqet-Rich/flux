import type { SessionState, WhyCode } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type TeamThatRings, teamThatRings } from '../../test/team-that-rings.ts';

// Who of a team rings the phone at once (6-director, 3.7).

const needsYou = (why: WhyCode): Partial<SessionState> => ({ run: 'needs_you', why });

type Who = 'director' | 'lead' | 'builder' | 'ordinary';

// In a whole team, one of them comes to stand so.
const ringsOf = async (who: Who, state: Partial<SessionState>): Promise<string[]> => {
  const world = await teamThatRings();
  world.set({ 'needs-you': true, idle: true, done: true });
  const boss = world.open('director');
  world.direct(boss);
  const lead = world.open('lead', 'director');
  const all = {
    director: boss,
    lead,
    builder: world.open('builder', lead),
    ordinary: world.open('ordinary'),
  };
  world.state(all[who], state);
  await world.round();
  await world.round();
  return world.shown();
};

test.each<[WhyCode, string]>([
  ['question', 'It asks you something.'],
  ['failed', 'Its last turn failed.'],
  ['cut', 'Its work was cut off.'],
  ['context_full', 'Its context is full.'],
  ['sign_in', 'A sign-in needs your yes or no.'],
])('for %s the Director and an ordinary session ring, and no other', async (why, text) => {
  const all = await Promise.all(
    (['director', 'ordinary', 'lead', 'builder'] as const).map((who) =>
      ringsOf(who, needsYou(why)),
    ),
  );
  expect(all).toEqual([[`director: ${text}`], [`ordinary: ${text}`], [], []]);
});

test('a team that is done with its work rings only for the Director', async () => {
  const done = { run: 'finished' } as const;
  const all = [ringsOf('director', done), ringsOf('lead', done), ringsOf('builder', done)];
  expect(await Promise.all(all)).toEqual([['director: It has finished.'], [], []]);
});

test('without anybody above, a Lead and a Builder ring for what they need, and for nothing else', async () => {
  const world = await teamThatRings();
  const lead = world.open('lead', 'director');
  world.set({ 'needs-you': true, idle: true, done: true });
  const closed = world.open('closed', 'director');
  const builder = world.open('builder', closed);
  world.settle(closed);
  world.state(lead, { run: 'finished' });
  world.state(builder, { run: 'finished' });
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([]);
  world.state(lead, needsYou('question'));
  world.state(builder, needsYou('failed'));
  await world.round();
  await world.round();
  expect(world.shown().toSorted()).toEqual([
    'builder: Its last turn failed.',
    'lead: It asks you something.',
  ]);
});

test('one whose manager goes away while it asks rings then, and once', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  const lead = world.open('lead', 'director');
  world.state(lead, needsYou('question'));
  await world.round();
  world.pass(3 * 3_600_000);
  await world.round();
  expect(world.shown()).toEqual([]);
  world.direct(null);
  await world.round();
  await world.round();
  await world.round();
  expect(world.shown()).toEqual(['lead: It asks you something.']);
});

test('it goes by the role at the moment of the ring', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  const lead = world.open('lead', 'director');
  world.state(lead, needsYou('question'));
  world.at().desk.see();
  world.direct(boss);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([]);
});

test('thirteen with one dead sign-in are one ring', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  const leads = ['one', 'two', 'three'].map((title) => world.open(title, 'director'));
  const builders = leads.flatMap((lead) => ['a', 'b', 'c'].map((title) => world.open(title, lead)));
  const all = [boss, ...leads, ...builders];
  expect(all).toHaveLength(13);
  for (const one of all) world.state(one, needsYou('sign_in'));
  await world.round();
  world.waits([boss, ...leads]);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual(['director: A sign-in needs your yes or no.']);
});

test('without a Director the Leads share one ring too, and a new trouble rings again', async () => {
  const world = await teamThatRings();
  const leads = ['one', 'two', 'three'].map((title) => world.open(title, 'director'));
  for (const one of leads) world.state(one, needsYou('sign_in'));
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(1);
  for (const one of leads) world.state(one, { run: 'working' });
  await world.round();
  for (const one of leads.slice(1)) world.state(one, needsYou('sign_in'));
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(2);
  for (const one of leads.slice(0, 1)) world.state(one, needsYou('no_agent'));
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(3);
});

test('ordinary sessions with a dead sign-in ring each for itself', async () => {
  const world = await teamThatRings();
  for (const title of ['one', 'two']) world.state(world.open(title), needsYou('sign_in'));
  await world.round();
  await world.round();
  expect(world.shown()).toHaveLength(2);
});

test('once the one that told of it has it no more, the next one tells of it', async () => {
  const world = await teamThatRings();
  const [one, two] = [world.open('one', 'director'), world.open('two', 'director')];
  world.state(one, needsYou('sign_in'));
  await world.round();
  await world.round();
  world.state(one, { run: 'working' });
  world.state(two, needsYou('sign_in'));
  await world.round();
  await world.round();
  expect(world.shown().map((text) => text.slice(0, 4))).toEqual(['one:', 'two:']);
});

test('that a manager went away is found though nothing was written of the session', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  world.state(world.open('lead', 'director'), needsYou('question'));
  await world.round();
  world.direct(null);
  const { desk } = world.at();
  // It is found in the first minute, and told in the next.
  world.pass(60_000);
  desk.work();
  world.pass(60_000);
  desk.work();
  await desk.idle();
  expect(world.shown()).toEqual(['lead: It asks you something.']);
});

// As the app does it, so that what it needed before is over with it.
const close = (world: TeamThatRings, session: string): void => {
  const { store } = world.at();
  const turn = store.values('session.state', session)[0]?.body.turn?.id ?? null;
  const value = { place: 'settled', turn, at: world.now() } as const;
  store.append([{ kind: 'session.mark', session, body: { name: 'place', value } }]);
};

test('one that told of a trouble and was then closed keeps nobody from telling of it', async () => {
  const world = await teamThatRings();
  const old = world.open('old', 'director');
  world.state(old, needsYou('sign_in'));
  await world.round();
  await world.round();
  close(world, old);
  const boss = world.open('director');
  world.direct(boss);
  world.state(boss, needsYou('sign_in'));
  await world.round();
  await world.round();
  expect(world.shown().map((text) => text.split(':')[0])).toEqual(['old', 'director']);
});

test('a Director that was settled before it became that still tells for its team', async () => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.state(boss, needsYou('sign_in'));
  close(world, boss);
  world.direct(boss);
  await world.round();
  await world.round();
  world.asks(world.open('lead', 'director'));
  world.waits([boss], 90);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual(['director: A sign-in needs your yes or no.']);
});

test('one that is closed while it needs somebody rings nobody', async () => {
  const world = await teamThatRings();
  const lead = world.open('lead', 'director');
  world.state(lead, needsYou('question'));
  close(world, lead);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([]);
});

test('the same trouble of two kinds of agent is two troubles', async () => {
  const world = await teamThatRings();
  const [lead, closed] = [world.open('lead', 'director'), world.open('closed', 'director')];
  world.settle(closed);
  const session = `${lead}-pi`;
  const body = { agent: 'pi', title: 'pi', message: { text: 'Hello' }, reportsTo: closed };
  world.at().store.append([{ kind: 'session.created', session, body }]);
  world.state(lead, needsYou('no_agent'));
  world.state(session, needsYou('no_agent'));
  await world.round();
  await world.round();
  expect(world.shown().toSorted()).toEqual([
    'lead: Its agent was not found on its box.',
    'pi: Its agent was not found on its box.',
  ]);
});

import { expect, test } from 'vitest';

import { first, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;
const asleep = `${network.attic}-asleep`;
const exported = `${network.workshop}-export`;

const send = (app: TestApp, session: string, text: string, mode = 'queue'): string =>
  app.command(session, 'session.send', { message: { text }, mode });

const states = (app: TestApp, id: string): string[] =>
  app
    .bodies('command.result')
    .filter((one) => one.id === id)
    .map(({ state }) => state);

const turnOf = (app: TestApp, session: string): string => app.row(session).state?.turn?.id ?? '';

test('a line can be made slow, and frames still come in order when it is fast again', () => {
  const app = new TestApp();
  app.box.slow(500);
  app.parts('sessions.list', {});
  app.clock.pass(999);
  expect(app.frames).toHaveLength(1);
  app.box.slow(0);
  app.parts('values.list', {});
  expect(app.frames).toHaveLength(1);
  app.clock.pass(1);
  expect(app.frames.at(-1)).toMatchObject({ id: 'question-1' });
  // Live frames of another session were on their way, and nothing overtakes them.
  app.clock.pass(500);
  expect(app.frames.at(-1)).toMatchObject({ id: 'question-2' });
});

test('a silent line says nothing, and closes after 75 seconds', () => {
  const app = new TestApp();
  app.box.silence();
  app.clock.pass(30_000);
  app.box.silence();
  expect(app.parts('sessions.list', {})).toEqual([]);
  app.clock.pass(44_999);
  expect(app.closed).toBe(0);
  app.clock.pass(1);
  expect(app.closed).toBe(1);
  app.clock.pass(75_000);
  expect(app.closed).toBe(1);
});

test('while it is behind it refuses whoever has seen something, and no one else', () => {
  const app = new TestApp();
  const { seen } = app.ask('session.page', { session: director, seen: {} });
  app.box.behind(true);
  expect(app.code('session.page', { session: director, seen, newer: true })).toBe('behind');
  expect(app.code('session.page', { session: director, seen: {} })).toBeUndefined();
  app.box.behind(false);
  expect(app.code('session.page', { session: director, seen, newer: true })).toBeUndefined();
});

test('a box that sleeps stands still, and goes on where it was when it wakes', () => {
  const app = new TestApp();
  send(app, exported, 'Hello');
  app.clock.pass(20);
  app.box.sleep(network.workshop);
  app.box.sleep(network.workshop);
  const waiting = send(app, exported, 'Later');
  app.clock.pass(60_000);
  expect(states(app, waiting)).toEqual([]);
  expect(app.bodies('turn.ended')).toEqual([]);
  app.box.wake(network.workshop);
  app.clock.pass(60_000);
  expect(states(app, waiting)).toEqual(['done']);
  expect(app.bodies('turn.ended').filter(({ how }) => how === 'finished').length).toBeGreaterThan(
    1,
  );
  // One frame each: nothing is said when it sleeps already.
  const said = app.frames.map((one) => JSON.stringify(one));
  expect(said.filter((text) => text.includes('"topic":"boxes"'))).toHaveLength(2);
  expect(app.live('boxes')).toMatchObject([
    { box: network.workshop, awake: false },
    { box: network.workshop, awake: true },
  ]);
});

test('one that sleeps while it stops a turn does not go on with it', () => {
  const app = new TestApp();
  send(app, exported, 'Hello');
  app.clock.pass(20);
  const stop = app.command(exported, 'session.stop', { turn: turnOf(app, exported) });
  app.box.sleep(network.workshop);
  app.box.wake(network.workshop);
  app.clock.pass(20_000);
  expect(states(app, stop)).toEqual(['started', 'done']);
  expect(app.bodies('turn.ended').map(({ how }) => how)).toEqual(['stopped']);
  expect(app.row(exported).state?.run).toBe('finished');
});

test('waking a box that is awake does not run its turn twice', () => {
  const app = new TestApp();
  send(app, exported, 'Hello');
  app.box.wake(network.workshop);
  app.clock.pass(60_000);
  expect(app.bodies('turn.ended')).toHaveLength(1);
});

test('the turns of other boxes go on', () => {
  const app = new TestApp();
  send(app, director, 'Hello');
  app.box.sleep(network.workshop);
  app.clock.pass(20_000);
  expect(app.bodies('turn.ended')).toHaveLength(1);
});

test('what waited for a box is done once, however often it wakes', () => {
  const app = new TestApp();
  const id = send(app, asleep, 'Good morning');
  app.box.wake(network.attic);
  app.clock.pass(20_000);
  app.box.sleep(network.attic);
  app.box.wake(network.attic);
  app.clock.pass(20_000);
  expect(states(app, id)).toEqual(['done']);
});

test('the box an app is connected to does not sleep, and nor does one that is not there', () => {
  const { box } = new TestApp();
  expect(() => {
    box.sleep(network.harbour);
  }).toThrow('is awake');
  expect(() => {
    box.wake('nobody');
  }).toThrow('there is no box');
});

test('a word in the message chooses how the turn ends', () => {
  const app = new TestApp();
  send(app, director, 'Ask me a question');
  app.clock.pass(20_000);
  expect(app.row(director).state).toMatchObject({ run: 'needs_you', why: 'question' });
  expect(app.bodies('choices').at(-1)?.options).toHaveLength(2);
  send(app, director, 'Now FAIL, please');
  app.clock.pass(20_000);
  expect(app.row(director).state).toMatchObject({ run: 'needs_you', why: 'failed' });
  expect(app.bodies('turn.ended').at(-1)).toMatchObject({ how: 'failed' });
  send(app, director, 'I was longing for this');
  app.clock.pass(5000);
  expect(app.row(director).state?.run).toBe('finished');
  send(app, director, 'Take a long while');
  app.clock.pass(5000);
  expect(app.row(director).state?.run).toBe('working');
});

test('"go on" gives a session that rests a message of its own, and not one that works', () => {
  const app = new TestApp();
  send(app, director, 'Now fail');
  app.clock.pass(20_000);
  const on = app.command(director, 'session.continue', {});
  expect(states(app, on)).toEqual(['done']);
  expect(app.row(director).state).toMatchObject({ run: 'working', turn: { openedBy: 'carry_on' } });
  expect(app.bodies('msg.user').at(-1)).toMatchObject({ id: on, from: 'flux' });
  expect(app.bodies('queue').at(-1)).toMatchObject({ id: on, what: 'carry_on', status: 'given' });
  expect(states(app, app.command(director, 'session.continue', {}))).toEqual(['refused']);
});

const left = (app: TestApp, session: string): string[] =>
  (app.row(session).state?.background ?? []).map((task) => task.id);

// The first task of all that run in the background.
const running = (app: TestApp): { session: string; id: string } =>
  first(
    app
      .ask('sessions.list', {})
      .sessions.flatMap(({ session }) => left(app, session).map((id) => ({ session, id }))),
  );

test('a task in the background can be stopped once', () => {
  const app = new TestApp();
  const { session, id } = running(app);
  const stop = (): string[] => states(app, app.command(session, 'task.stop', { task: id }));
  const before = left(app, session);
  expect(before).toContain(id);
  expect(stop()).toEqual(['done']);
  expect(left(app, session)).toEqual(before.filter((one) => one !== id));
  expect(stop()).toEqual(['refused']);
});

import type { CommandResult } from '@flux/protocol';
import { expect, test } from 'vitest';

import { first, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;

const say = (app: TestApp, text: string, mode = 'steer'): string =>
  app.command(director, 'session.send', { message: { text }, mode });

const results = (app: TestApp, id: string): CommandResult[] =>
  app.bodies('command.result').filter((one) => one.id === id);

const turnOf = (app: TestApp): string => app.row(director).state?.turn?.id ?? '';

test('a steer goes into the running turn, and one in the queue waits for the next', () => {
  const app = new TestApp();
  say(app, 'First');
  const turn = turnOf(app);
  const steer = say(app, 'And this');
  const queued = say(app, 'Then that', 'queue');
  expect(app.row(director)).toMatchObject({ queued: 1 });
  expect(app.bodies('msg.user').at(-1)).toMatchObject({ id: steer, turn });
  app.clock.pass(10_000);
  expect(app.bodies('msg.user').at(-1)).toMatchObject({ id: queued, turn: turnOf(app) });
  expect(turnOf(app)).not.toBe(turn);
  expect(first(app.bodies('turn.ended')).read).toContain(steer);
});

test('stop says that it has started, and is done when the turn has ended', () => {
  const app = new TestApp();
  say(app, 'First');
  app.ask('session.page', { session: director, seen: {} });
  app.clock.pass(45);
  expect(app.live('tool').at(-1)).toMatchObject({ state: 'running' });
  const turn = turnOf(app);
  const queued = say(app, 'Wait', 'queue');
  expect(results(app, app.command(director, 'session.stop', { turn: 'another' }))).toMatchObject([
    { state: 'refused', code: 'not_possible' },
  ]);
  const stop = app.command(director, 'session.stop', { turn });
  expect(results(app, stop)).toMatchObject([{ state: 'started' }]);
  expect(app.row(director)).toMatchObject({ queued: 1, state: { run: 'working', doing: 'stop' } });
  expect(app.bodies('queue').at(-1)).toMatchObject({ id: queued, status: 'held' });
  expect(app.live('tool').at(-1)).toMatchObject({ state: 'failed' });
  // A second press finds it stopping.
  expect(results(app, app.command(director, 'session.stop', { turn }))).toMatchObject([
    { code: 'not_possible' },
  ]);
  // Sent again, there is only the start to bring so far.
  const until = app.clock.now() + 1000;
  app.ask('command.send', { id: stop, to: director, name: 'session.stop', args: { turn }, until });
  expect(results(app, stop)).toMatchObject([{ state: 'started' }, { state: 'started' }]);

  app.clock.pass(10_000);
  expect(results(app, stop).at(-1)).toMatchObject({ state: 'done' });
  expect(app.bodies('turn.ended')).toMatchObject([{ turn, how: 'stopped' }]);
  expect(app.row(director)).toMatchObject({
    queued: 1,
    state: { run: 'finished', doing: 'none' },
  });
  // It also lets go of the queue, and as a steer it goes first.
  say(app, 'Go on');
  app.clock.pass(20_000);
  expect(app.row(director)).toMatchObject({ queued: 0 });
  expect(app.bodies('msg.user').map(({ text }) => text)).toEqual(['First', 'Go on', 'Wait']);
});

test('a steer that was not read before a stop goes back to the front, held', () => {
  const app = new TestApp();
  say(app, 'First');
  say(app, 'Wait', 'queue');
  const steer = say(app, 'And this');
  app.command(director, 'session.stop', { turn: turnOf(app) });
  app.clock.pass(10_000);
  expect(first(app.bodies('turn.ended')).read).not.toContain(steer);
  expect(app.bodies('queue').at(-1)).toMatchObject({
    id: steer,
    status: 'held',
    turn: null,
    message: { text: 'And this' },
  });
  expect(app.row(director).queued).toBe(2);
  app.command(director, 'queue.now', { message: steer });
  app.clock.pass(20_000);
  const given = app.bodies('msg.user').map(({ text }) => text);
  expect(given).toEqual(['First', 'And this', 'And this', 'Wait']);
});

test('written to while it stops, it goes on with that, and holds nothing back', () => {
  const app = new TestApp();
  say(app, 'First');
  const unread = say(app, 'And this');
  app.command(director, 'session.stop', { turn: turnOf(app) });
  const next = say(app, 'Rather that');
  expect(app.row(director)).toMatchObject({ queued: 1, state: { doing: 'stop' } });
  app.clock.pass(20_000);
  expect(app.row(director)).toMatchObject({ queued: 0, state: { run: 'finished' } });
  const given = app.bodies('msg.user').map(({ id }) => id);
  expect(given.slice(2).toSorted()).toEqual([unread, next].toSorted());
});

test('what waits in the queue can be edited, removed or sent now', () => {
  const app = new TestApp();
  say(app, 'First');
  const [one, two, three] = ['One', 'Two', 'Three', 'Four'].map((text) => say(app, text, 'queue'));
  app.command(director, 'queue.edit', { message: one, edited: { text: 'Better' } });
  app.command(director, 'queue.remove', { message: two });
  app.command(director, 'queue.now', { message: three });
  app.clock.pass(20_000);
  expect(app.bodies('msg.user').map(({ text }) => text)).toEqual([
    'First',
    'Three',
    'Better',
    'Four',
  ]);
  for (const name of ['queue.edit', 'queue.remove', 'queue.now']) {
    const args = { message: one, edited: { text: 'Late' } };
    expect(results(app, app.command(director, name, args))).toMatchObject([
      { state: 'refused', code: 'not_possible' },
    ]);
  }
});

// Stopped, with these waiting.
const heldWith = (texts: string[]): { app: TestApp; ids: string[] } => {
  const app = new TestApp();
  say(app, 'First');
  const ids = texts.map((text) => say(app, text, 'queue'));
  app.command(director, 'session.stop', { turn: turnOf(app) });
  app.clock.pass(100);
  return { app, ids };
};

test('one that is held can be removed or edited, and stays held', () => {
  const { app, ids } = heldWith(['One', 'Two', 'Three']);
  const [one, two] = ids;
  app.command(director, 'queue.remove', { message: one });
  app.command(director, 'queue.edit', { message: two, edited: { text: 'Better' } });
  app.clock.pass(10_000);
  expect(app.row(director)).toMatchObject({ queued: 2, state: { run: 'finished' } });
  say(app, 'Go on');
  app.clock.pass(20_000);
  expect(app.bodies('msg.user').map(({ text }) => text)).toEqual([
    'First',
    'Go on',
    'Better',
    'Three',
  ]);
});

test('"send now" on a held one lets go of all of them, and that one is a steer', () => {
  const { app, ids } = heldWith(['One', 'Two', 'Three']);
  app.command(director, 'queue.now', { message: ids[1] });
  app.clock.pass(20_000);
  expect(app.bodies('msg.user').map(({ text }) => text)).toEqual(['First', 'Two', 'One', 'Three']);
  expect(app.row(director).queued).toBe(0);
});

test('an app that has the session open is told the order whenever it changes, and then only', () => {
  const app = new TestApp();
  const orders = (): string[][] => app.live('queue').map(({ ids }) => ids);
  say(app, 'First');
  const one = say(app, 'One', 'queue');
  expect(orders()).toEqual([]);
  app.ask('session.page', { session: director, seen: {} });
  const two = say(app, 'Two', 'queue');
  const [entries, row, order] = app.frames.filter(({ type }) => type === 'live').slice(-3);
  expect([entries, row, order]).toMatchObject([
    { topic: 'entries' },
    { topic: 'session' },
    { topic: 'queue', data: { session: director, ids: [one, two] } },
  ]);
  app.command(director, 'queue.edit', { message: one, edited: { text: 'Better' } });
  expect(orders()).toEqual([[one, two]]);
  app.command(director, 'queue.remove', { message: one });
  app.clock.pass(20_000);
  expect(orders()).toEqual([[one, two], [two], []]);
  app.ask('session.leave', { session: director });
  say(app, 'Last', 'queue');
  expect(orders()).toHaveLength(3);
});

test('"send now" keeps its place, so a steer that is older still goes before it', () => {
  const app = new TestApp();
  say(app, 'First');
  const queued = ['One', 'Two'].map((text) => say(app, text, 'queue'));
  const [, two] = queued;
  say(app, 'Unread');
  app.command(director, 'session.stop', { turn: turnOf(app) });
  app.clock.pass(100);
  app.command(director, 'queue.now', { message: two });
  app.clock.pass(30_000);
  expect(app.bodies('msg.user').map(({ text }) => text)).toEqual([
    'First',
    'Unread',
    'Two',
    'Unread',
    'One',
  ]);
});

test('a stop sent again after its turn has ended brings that it is done', () => {
  const app = new TestApp();
  say(app, 'First');
  const turn = turnOf(app);
  const id = app.command(director, 'session.stop', { turn });
  app.clock.pass(10_000);
  const until = app.clock.now() + 1000;
  app.ask('command.send', { id, to: director, name: 'session.stop', args: { turn }, until });
  expect(results(app, id).map(({ state }) => state)).toEqual(['started', 'done', 'done']);
});

const mark = { kind: 'session.deleted', session: director } as const;

test('deleted while it stops, its turn ends once', () => {
  const app = new TestApp();
  say(app, 'First');
  app.command(director, 'session.stop', { turn: turnOf(app) });
  app.ask('value.set', { ...mark, body: { deleted: true }, stamp: null });
  app.clock.pass(10_000);
  expect(app.bodies('turn.ended')).toHaveLength(1);
});

test('one that is told it is not deleted goes on with its turn', () => {
  const app = new TestApp();
  say(app, 'First');
  app.ask('value.set', { ...mark, body: { deleted: false }, stamp: null });
  app.clock.pass(20_000);
  expect(app.bodies('turn.ended')).toMatchObject([{ how: 'finished' }]);
});

test('a deleted session is stopped, takes nothing new, and brought back it stays at rest', () => {
  const app = new TestApp();
  say(app, 'First');
  const queued = say(app, 'Wait', 'queue');
  const { stamp } = app.ask('value.set', { ...mark, body: { deleted: true }, stamp: null });
  app.clock.pass(10_000);
  expect(app.bodies('turn.ended')).toMatchObject([{ how: 'stopped' }]);
  expect(results(app, say(app, 'Hello?'))).toMatchObject([
    { state: 'refused', code: 'not_possible' },
  ]);
  app.ask('value.set', { ...mark, body: { deleted: false }, stamp });
  app.clock.pass(10_000);
  expect(app.row(director)).toMatchObject({ queued: 1, state: { run: 'finished' } });
  expect(app.bodies('queue').at(-1)).toMatchObject({ id: queued, status: 'held' });
  expect(app.bodies('turn.ended')).toHaveLength(1);
});

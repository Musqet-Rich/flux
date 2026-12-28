import { expect, test } from 'vitest';

import { first, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;

const say = (app: TestApp, text: string, mode = 'steer'): string =>
  app.command(director, 'session.send', { message: { text }, mode });

const turnOf = (app: TestApp): string => app.row(director).state?.turn?.id ?? '';

test('a steer is read once, whenever in the turn it comes', () => {
  // A turn takes a good second at this pace.
  for (let at = 0; at < 60; at += 1) {
    const app = new TestApp({ pace: 25 });
    say(app, 'First');
    app.clock.pass(at * 25);
    const steer = say(app, 'And this');
    app.clock.pass(20_000);
    const read = app.bodies('turn.ended').flatMap((one) => one.read);
    expect(read.filter((id) => id === steer)).toHaveLength(1);
    expect(app.row(director).queued).toBe(0);
  }
});

test('a turn that opens takes all steers that wait, so a later one does not get before them', () => {
  const app = new TestApp();
  say(app, 'First');
  for (const text of ['S1', 'S2', 'S3']) say(app, text);
  const [one, two] = ['Q1', 'Q2'].map((text) => say(app, text, 'queue'));
  app.command(director, 'session.stop', { turn: turnOf(app) });
  app.clock.pass(100);
  app.command(director, 'queue.now', { message: two });
  app.command(director, 'queue.now', { message: one });
  const four = say(app, 'S4');
  app.clock.pass(30_000);
  const given = app.bodies('msg.user').map(({ text }) => text);
  expect(given.slice(4)).toEqual(['S1', 'S2', 'S3', 'Q2', 'Q1', 'S4']);
  const ended = app.bodies('turn.ended').at(-1);
  expect(ended?.read).toHaveLength(6);
  expect(ended?.read.at(-1)).toBe(four);
});

test('it reads a steer after the step it is at, so a later stop does not bring that back', () => {
  const app = new TestApp();
  say(app, 'First');
  const steer = say(app, 'And this');
  // The first piece of text is written by now.
  app.clock.pass(60);
  expect(app.bodies('msg.agent')).toHaveLength(1);
  app.command(director, 'session.stop', { turn: turnOf(app) });
  app.clock.pass(10_000);
  expect(first(app.bodies('turn.ended')).read).toContain(steer);
  expect(app.row(director).queued).toBe(0);
});

test('what is queued behind the steer that opens a turn waits for a turn of its own', () => {
  const app = new TestApp();
  say(app, 'First');
  for (const text of ['One', 'Two']) say(app, text, 'queue');
  app.command(director, 'session.stop', { turn: turnOf(app) });
  app.clock.pass(100);
  say(app, 'Go on');
  app.clock.pass(30_000);
  const turns = app.bodies('msg.user').map(({ turn }) => turn);
  expect(new Set(turns).size).toBe(4);
});

import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const quiet = `${network.workshop}-quiet`;

const letKnow = (app: TestApp, text: string): string =>
  app.command(quiet, 'session.send', { message: { text }, mode: 'queue', onlyToKnow: true });

const say = (app: TestApp, text: string): string =>
  app.command(quiet, 'session.send', { message: { text }, mode: 'steer' });

const given = (app: TestApp): string[] => app.bodies('msg.user').map(({ text }) => text);

const stop = (app: TestApp): string =>
  app.command(quiet, 'session.stop', { turn: app.row(quiet).state?.turn?.id ?? '' });

const removed = (app: TestApp): string[] =>
  app.bodies('queue').flatMap(({ id, status }) => (status === 'removed' ? [id] : []));

test('the newest 20 are kept, and are given in order', () => {
  const app = new TestApp();
  const ids = Array.from({ length: 22 }, (_, at) => letKnow(app, `Note ${String(at)}`));
  expect(removed(app)).toEqual(ids.slice(0, 2));
  app.clock.pass(10_000);
  expect(given(app)).toEqual([]);
  say(app, 'Go on');
  expect(given(app)).toEqual([
    ...Array.from({ length: 20 }, (_, at) => `Note ${String(at + 2)}`),
    'Go on',
  ]);
});

test('one is good for 24 hours', () => {
  const app = new TestApp();
  const old = letKnow(app, 'Old');
  app.clock.pass(1);
  letKnow(app, 'Just in time');
  app.clock.pass(24 * 60 * 60_000);
  say(app, 'Go on');
  expect(given(app)).toEqual(['Just in time', 'Go on']);
  expect(removed(app)).toEqual([old]);
});

test('none goes in front of a command, and a path is none', () => {
  const app = new TestApp();
  letKnow(app, 'To know');
  say(app, '/context');
  app.clock.pass(20_000);
  expect(given(app)).toEqual(['/context']);
  say(app, '/tmp/notes.md is the file');
  expect(given(app)).toEqual(['/context', 'To know', '/tmp/notes.md is the file']);
});

test('what is held stays held, and a steer goes in without it', () => {
  const app = new TestApp();
  say(app, 'First');
  app.command(quiet, 'session.send', { message: { text: 'Wait' }, mode: 'queue' });
  stop(app);
  app.clock.pass(10_000);
  letKnow(app, 'To know');
  app.clock.pass(10_000);
  expect(given(app)).toEqual(['First']);
  expect(app.row(quiet)).toMatchObject({ queued: 1, state: { run: 'finished' } });
  say(app, 'Go on');
  letKnow(app, 'For the turn after');
  say(app, 'And this');
  expect(given(app)).toEqual(['First', 'To know', 'Go on', 'And this']);
});

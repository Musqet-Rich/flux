import type { Frame, Requests } from '@flux/protocol';
import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

type Answer = Extract<Frame, { type: 'res' }>;
type Said = Requests['terminal.read']['result'];

const session = `${network.harbour}-guide`;
const answers = (app: TestApp): Answer[] =>
  app.frames.filter((one): one is Answer => one.type === 'res');

// What a command says, all at once.
const said = (command: string, wait = 0): Said => {
  const app = new TestApp();
  app.ask('terminal.run', { id: 'a', command });
  app.clock.pass(wait);
  return app.ask('terminal.read', { id: 'a', from: 0 });
};

test('it knows a few commands, and says so of the others', () => {
  expect(said('echo  one two')).toEqual({ text: 'one two\n', end: { code: 0, signal: null } });
  expect(said('pwd').text).toBe('~/work/shop\n');
  expect(said('date').text).toContain('2027');
  expect(said('git status').text).toContain('\u{1B}[31mmodified:');
  expect(said('npm test', 2000)).toMatchObject({ end: { code: 1 } });
  expect(said('seq 3').text).toBe('1\n2\n3\n');
  expect(said('vim')).toMatchObject({ end: { code: 127 } });
  expect(said('constructor')).toMatchObject({ end: { code: 127 } });
});

test('an answer comes once there is something to say, or empty after ten seconds', () => {
  const app = new TestApp();
  app.ask('terminal.run', { id: 'a', session, command: 'sleep 12' });
  expect(app.parts('terminal.read', { id: 'a', from: 0 })).toEqual([]);
  app.clock.pass(10_000);
  expect(answers(app).at(-1)).toMatchObject({ result: { text: '' } });
  app.parts('terminal.read', { id: 'a', from: 0 });
  app.clock.pass(2000);
  expect(answers(app).at(-1)).toMatchObject({ result: { text: '', end: { code: 0 } } });
});

test('each session has its own, and another box is asked as this one is', () => {
  const app = new TestApp();
  app.ask('terminal.run', { id: 'a', session, command: 'sleep 1' });
  expect(app.ask('terminal.run', { id: 'b', command: 'true' })).toEqual({});
  expect(app.ask('terminal.where', { session })).toEqual({ folder: '~/work/shop' });
});

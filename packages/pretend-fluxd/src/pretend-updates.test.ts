import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const { harbour, workshop } = network;
const states = (app: TestApp): string[] => app.bodies('box.update').map(({ state }) => state);
const results = (app: TestApp, id: string): unknown[] =>
  app.bodies('command.result').filter((one) => one.id === id);

test('a look finds the newer version and leaves all as it is', () => {
  const app = new TestApp();
  const id = app.command(workshop, 'box.update', { look: true });
  app.clock.pass(10_000);
  expect(states(app)).toEqual(['looking', 'found']);
  expect(results(app, id)).toMatchObject([
    { state: 'started' },
    { state: 'done', answer: { version: '3.0.1' } },
  ]);
  expect(app.bodies('box.info')).toEqual([]);
});

test('an update waits for the turns of its box, or for none if somebody says so', () => {
  const app = new TestApp({ pace: 3000 });
  const session = `${workshop}-export`;
  app.command(session, 'session.send', { message: { text: 'Ship it' }, mode: 'steer' });
  const id = app.command(workshop, 'box.update', {});
  app.clock.pass(3500);
  expect(app.bodies('box.update').at(-1)).toMatchObject({ state: 'waiting', version: '3.0.1' });
  expect(app.bodies('box.update').at(-1)?.sessions).toContain(session);
  const second = app.command(workshop, 'box.update', {});
  expect(results(app, second)).toMatchObject([{ state: 'refused', code: 'under_way' }]);
  const now = app.command(workshop, 'box.update', { now: true });
  expect(results(app, now)).toMatchObject([{ state: 'done' }]);
  app.clock.pass(4000);
  expect(states(app).slice(-2)).toEqual(['restarting', 'updated']);
  expect(app.bodies('box.info')).toMatchObject([{ version: '3.0.1' }]);
  expect(results(app, id).at(-1)).toMatchObject({ state: 'done' });
  app.command(workshop, 'box.update', { look: true });
  app.clock.pass(2000);
  expect(states(app).at(-1)).toBe('newest');
});

test('a session is no box', () => {
  const app = new TestApp();
  const id = app.command(`${harbour}-director`, 'box.update', {});
  expect(results(app, id)).toMatchObject([{ state: 'refused', code: 'not_possible' }]);
});

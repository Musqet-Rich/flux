import { expect, test } from 'vitest';

import { first, readAll, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const quiet = `${network.workshop}-no-answer`;
const send = (value: string, stamp: number | null): object => ({
  kind: 'setting',
  body: { name: 'send', value },
  stamp,
});

test('writes a change, tells the app, and answers a repeat without writing', () => {
  const app = new TestApp();
  const change = {
    kind: 'setting',
    body: { name: 'send', value: 'queue' },
    stamp: null,
  } as const;
  const written = app.ask('value.set', change);
  expect(app.entries()).toMatchObject([
    { kind: 'setting', body: { name: 'send', value: 'queue' } },
  ]);
  expect(first(app.entries()).stamp).toBe(written.stamp);
  expect(app.ask('value.set', change)).toEqual(written);
  expect(app.entries()).toHaveLength(1);
});

test('refuses a change of something that has changed since, with the entry in force', () => {
  const app = new TestApp();
  app.parts('value.set', send('queue', null));
  const [refused] = app.parts('value.set', send('steer', null));
  const entry = first(app.entries());
  expect(refused).toMatchObject({ ok: false, error: { code: 'newer', entry: entry.text } });
  // The same choice again, on purpose, is a new one.
  expect(app.parts('value.set', send('queue', entry.stamp))[0]).toMatchObject({ ok: true });
  expect(app.entries()).toHaveLength(2);
});

test('keeps the fields that the change leaves out', () => {
  const app = new TestApp();
  const { entries } = app.ask('values.list', {});
  const { stamp } = first(readAll(entries.filter((text) => text.includes('Spare API'))));
  const id = network.spare;
  app.parts('value.set', { kind: 'account', body: { id, limit: 20 }, stamp });
  expect(app.bodies('account')).toEqual([{ id, name: 'Spare API', type: 'api', limit: 20 }]);
});

test('fills in when a place was set by its own clock, and knows its repeat all the same', () => {
  const app = new TestApp();
  const settle = {
    kind: 'session.mark',
    session: quiet,
    body: { name: 'place', value: { place: 'settled', at: 5 } },
    stamp: null,
  };
  app.parts('value.set', settle);
  const at = app.clock.now();
  app.clock.pass(1000);
  expect(app.code('value.set', settle)).toBeUndefined();
  expect(app.entries()).toHaveLength(1);
  expect(app.row(quiet).place).toEqual({ place: 'settled', at });
});

test('a mark shows in the list, and a deleted session says when', () => {
  const app = new TestApp();
  const mark = (body: object): void => {
    app.parts('value.set', { kind: 'session.mark', session: quiet, body, stamp: null });
  };
  mark({ name: 'title', value: 'Boss' });
  mark({ name: 'order', value: 2 });
  mark({ name: 'seen', value: 'quiet-turn-2' });
  const deleted = { kind: 'session.deleted', session: quiet, body: { deleted: true } };
  app.parts('value.set', { ...deleted, stamp: null });
  expect(app.row(quiet)).toMatchObject({
    title: 'Boss',
    order: 2,
    seen: 'quiet-turn-2',
    deleted: app.clock.now(),
  });
});

test('refuses a value that makes no sense', () => {
  const app = new TestApp();
  expect(app.code('value.set', send('shout', null))).toBe('bad_request');
  expect(app.entries()).toEqual([]);
});

test('what the team does not allow is refused, and says why', () => {
  const app = new TestApp();
  const boss = `${network.harbour}-director`;
  const [answer] = app.parts('value.set', {
    kind: 'session.deleted',
    session: boss,
    body: { deleted: true },
    stamp: null,
  });
  expect(answer).toMatchObject({
    error: {
      code: 'not_allowed',
      text: 'This is the Director. Choose another one before you delete it.',
    },
  });
  expect(app.entries()).toEqual([]);
});

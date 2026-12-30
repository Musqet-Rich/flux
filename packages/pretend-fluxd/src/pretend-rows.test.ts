import type { KnownEntry } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { first, readAll, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const guide = `${network.harbour}-guide`;
const quiet = `${network.workshop}-no-answer`;

test('a page names the logs that hold the session, and no others', () => {
  const app = new TestApp();
  const asleep = `${network.attic}-asleep`;
  const { seen } = app.ask('session.page', { session: asleep, seen: {} });
  expect(Object.keys(seen).map((log) => log.slice(0, 22))).toEqual([network.attic]);
  // A mark is written by the box that is asked, in a log of its own.
  const body = { name: 'title', value: 'Photos' };
  app.ask('value.set', { kind: 'session.mark', session: asleep, body, stamp: null });
  const later = app.ask('session.page', { session: asleep, seen: {} });
  expect(Object.keys(later.seen)).toHaveLength(2);
});

const queueOf = (parts: readonly { queue?: string[] | undefined }[]): KnownEntry[] =>
  readAll(parts.flatMap(({ queue }) => queue ?? []));

test('a page has the queue as it stands beside it, but not an older page', () => {
  const app = new TestApp();
  const send = (text: string, mode: string): string =>
    app.command(guide, 'session.send', { message: { text }, mode });
  send('Begin', 'steer');
  const queued = send('Wait', 'queue');
  const better = { message: queued, edited: { text: 'Better' } };
  for (let at = 0; at < 60; at += 1) send(`Steer ${String(at)}`, 'steer');
  app.command(guide, 'queue.edit', better);
  const page = app.ask('session.page', { session: guide, seen: {} });
  expect(queueOf([page])).toMatchObject([
    { kind: 'queue', body: { id: queued, status: 'waiting', message: { text: 'Better' } } },
  ]);
  const { log, seq } = first(readAll(page.entries));
  const before = { log, seq };
  const older = app.ask('session.page', { session: guide, seen: page.seen, before });
  expect(older).not.toHaveProperty('queue');
  expect(app.ask('session.page', { session: quiet, seen: {} }).queue).toEqual([]);

  const small = new TestApp({ partSize: 1 });
  const ids = ['A', 'B'].map((text) =>
    small.command(quiet, 'session.send', { message: { text }, mode: 'queue' }),
  );
  small.command(quiet, 'session.send', { message: { text: 'C' }, mode: 'queue' });
  const parts = small.results('session.page', { session: quiet, seen: {} });
  expect(parts.length).toBeGreaterThan(5);
  // The first was given at once.
  expect(queueOf(parts)).toMatchObject([
    { body: { id: ids[1] } },
    { body: { message: { text: 'C' } } },
  ]);
});

test('a row has the stamp of each value in it, and a changed row is sent whole', () => {
  const app = new TestApp();
  expect(app.row(quiet)).not.toHaveProperty('stamps');
  const mark = { kind: 'session.mark', session: quiet } as const;
  const one = app.ask('value.set', {
    ...mark,
    body: { name: 'title', value: 'A' },
    stamp: null,
  });
  expect(app.row(quiet).stamps).toEqual({ title: one.stamp });
  // What the row gives is enough to change it again.
  const { stamp } = one;
  app.ask('value.set', { ...mark, body: { name: 'title', value: 'B' }, stamp });
  const deleted = { kind: 'session.deleted', session: quiet, stamp: null } as const;
  app.ask('value.set', { ...deleted, body: { deleted: true } });
  app.ask('value.set', { kind: 'setting', body: { name: 'send', value: 'queue' }, stamp: null });
  const rows = app.live('session');
  expect(rows.map(({ title }) => title)).toEqual(['A', 'B', 'B']);
  expect(rows.at(-1)).toEqual(app.row(quiet));
  expect(rows.at(-1)?.stamps?.deleted).toBeTypeOf('number');
});

test('a question for another box is passed on, or that box is away', () => {
  const app = new TestApp();
  const params = { text: 'the' };
  const ask = (to: string): unknown => {
    app.line.send({ type: 'req', id: to, method: 'search', params, to });
    app.clock.pass(0);
    return app.frames.at(-1);
  };
  expect(ask(network.workshop)).toMatchObject({ ok: true });
  expect(ask(guide)).toMatchObject({ ok: true });
  for (const to of [network.attic, `${network.attic}-asleep`]) {
    expect(ask(to)).toMatchObject({ ok: false, error: { code: 'away' } });
  }
  for (const to of ['x'.repeat(22), `${network.harbour}-nobody`]) {
    expect(ask(to)).toMatchObject({ ok: false, error: { code: 'not_found' } });
  }
});

test('a write brings one new row for each session it is about, and nothing before a hello', () => {
  const app = new TestApp();
  const heard: string[] = [];
  app.box.open({
    frame: ({ type }) => {
      heard.push(type);
    },
    closed: vi.fn<() => void>(),
  });
  app.command(quiet, 'session.send', { message: { text: 'Hello' }, mode: 'steer' });
  const rows = app.live('session').length;
  expect(rows).toBe(app.live('entries').length - 1);
  expect(heard).toEqual(['hello']);
});

test('of a team it says whom the last report needs and what it says, of those that wait', () => {
  const { sessions } = new TestApp().ask('sessions.list', {});
  const needs = new Map(sessions.map(({ title, reportNeeds }) => [title, reportNeeds]));
  expect(needs.get('Take new pictures')).toBe('operator');
  expect(sessions.find(({ title }) => title === 'Take new pictures')).toMatchObject({
    reportKind: 'question',
    reportStatus: 'Shall I take the dark ones as well?',
  });
  // Its report is on what is done, and it waits for nobody.
  expect(needs.get('Look for dead links')).toBeUndefined();
  expect([...needs.values()].filter((one) => one !== undefined)).toHaveLength(1);
});

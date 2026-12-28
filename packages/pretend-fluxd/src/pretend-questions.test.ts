import type { KnownEntry } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { first, readAll, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const guide = `${network.harbour}-guide`;
const director = `${network.harbour}-director`;

test('lists every session with its owner and state', () => {
  const { sessions } = new TestApp().ask('sessions.list', {});
  expect(sessions.map(({ title, owner, state }) => [title, owner, state?.run])).toEqual([
    ['Director', network.harbour, 'needs_you'],
    ['Export rounding', network.workshop, 'finished'],
    ['Check the guide', network.harbour, 'finished'],
    ['Sort the old photos', network.attic, 'finished'],
  ]);
  expect(sessions[0]?.state).toMatchObject({ why: 'question' });
  expect(sessions[1]).toMatchObject({ reportsTo: director, queued: 0 });
});

test('gives the values in force with their stamps, and each box as it stands', () => {
  const { entries, boxes } = new TestApp().ask('values.list', {});
  const kinds = new Set(readAll(entries).map(({ kind }) => kind));
  expect([...kinds].toSorted()).toEqual([
    'account',
    'account.state',
    'account.using',
    'box.info',
    'setting',
  ]);
  expect(boxes.map(({ box, awake }) => [box, awake])).toEqual([
    [network.harbour, true],
    [network.workshop, true],
    [network.attic, false],
  ]);
});

test('large answers come in parts that hold the same as the whole', () => {
  const question = { session: guide, seen: {} };
  const whole = new TestApp().ask('session.page', question);
  const app = new TestApp({ partSize: 2000 });
  const frames = app.parts('session.page', question);
  expect(frames.length).toBeGreaterThan(5);
  expect(frames.at(-1)).not.toHaveProperty('more');
  for (const frame of frames.slice(0, -1)) expect(frame).toMatchObject({ more: true });
  const parts = app.results('session.page', question);
  expect(parts.flatMap(({ entries }) => entries)).toEqual(whole.entries);

  const values = new TestApp({ partSize: 1 }).results('values.list', {});
  expect(values.flatMap(({ boxes }) => boxes)).toHaveLength(3);
});

const messages = (page: readonly { kind: string }[]): number =>
  page.filter(({ kind }) => kind.startsWith('msg.')).length;

test('a page is the newest 50 messages, and the pages before it leave nothing out', () => {
  const app = new TestApp();
  let page = app.ask('session.page', { session: guide, seen: {} });
  const read = [readAll(page.entries)];
  while (page.older) {
    const { log, seq } = first(readAll(page.entries));
    page = app.ask('session.page', { session: guide, seen: page.seen, before: { log, seq } });
    read.push(readAll(page.entries));
  }
  expect(read.map((one) => messages(one))).toEqual([50, 50, 50, 30]);
  const all = read.toReversed().flat();
  const start = first(all);
  expect(start.kind).toBe('session.created');
  expect(all.map(({ seq }) => seq)).toEqual(all.map((_, at) => start.seq + at));
});

test('gives what is new since, says if that is more than a page, and says if it is behind', () => {
  const app = new TestApp();
  const { seen } = app.ask('session.page', { session: guide, seen: {} });
  const none = app.ask('session.page', { session: guide, seen, newer: true });
  expect(none).toEqual({ entries: [], queue: [], seen, older: false });
  const some = Object.fromEntries(Object.entries(seen).map(([name, last]) => [name, last - 3]));
  const few = app.ask('session.page', { session: guide, seen: some, newer: true });
  expect(few.entries.length).toBeGreaterThan(0);
  expect(few.older).toBe(false);
  expect(app.ask('session.page', { session: guide, seen: {}, newer: true }).older).toBe(true);
  // A page full of messages, with the end of the turn before them: still all there is.
  const { log, seq } = first(
    readAll(app.ask('session.page', { session: guide, seen: {} }).entries),
  );
  const full = app.ask('session.page', {
    session: guide,
    seen: { ...seen, [log]: seq - 2 },
    newer: true,
  });
  expect(full.older).toBe(false);
  expect(first(readAll(full.entries)).seq).toBe(seq - 1);
  const ahead = Object.fromEntries(Object.entries(seen).map(([name, last]) => [name, last + 1]));
  expect(app.code('session.page', { session: guide, seen: ahead, newer: true })).toBe('behind');
  const lost = { [`${network.attic}.lost`]: 1 };
  expect(app.code('session.page', { session: guide, seen: lost })).toBe('behind');
});

test('finds messages by their words, whatever the capitals', () => {
  const { hits } = new TestApp().ask('search', { text: 'ROUND once' });
  expect(hits).toMatchObject([{ session: `${network.workshop}-export` }]);
});

test('refuses what it does not know, cannot read, or has not', () => {
  const app = new TestApp();
  expect(app.code('weather.get', {})).toBe('unsupported');
  expect(app.code('log.have', { logs: {} })).toBe('unsupported');
  expect(app.code('session.page', { session: 7, seen: {} })).toBe('bad_request');
  expect(app.code('session.page', { session: `${network.harbour}-no`, seen: {} })).toBe(
    'not_found',
  );
  const before = { log: `${network.harbour}.no`, seq: 1 };
  expect(app.code('session.page', { session: guide, seen: {}, before })).toBe('not_found');
  expect(app.code('detail.get', { sort: 'tools', id: 'a', from: 0 })).toBe('not_found');
});

test('ignores a frame it does not know, and what comes before the hello', () => {
  const app = new TestApp();
  app.line.send({ type: 'wave', id: 'x' });
  app.line.send({ type: 'live', topic: 'weather', data: {} });
  app.line.send({ type: 'req', id: 'no method' });
  expect(app.ask('sessions.list', {}).sessions).toHaveLength(4);

  const rude = new TestApp();
  const heard: string[] = [];
  const line = rude.box.open({
    frame: ({ type }) => {
      heard.push(type);
    },
    closed: () => {},
  });
  line.send({ type: 'req', id: 'q', method: 'sessions.list', params: {} });
  rude.clock.pass(0);
  expect(heard).toEqual(['hello']);
});

test('a frame takes the time it is told to, and what is on its way when the line breaks is lost', () => {
  const app = new TestApp({ delay: 100 });
  app.clock.pass(100);
  expect(app.frames.map(({ type }) => type)).toEqual(['hello']);
  expect(app.parts('sessions.list', {})).toEqual([]);
  app.clock.pass(199);
  expect(app.frames).toHaveLength(1);
  app.clock.pass(1);
  expect(app.frames).toHaveLength(2);
  app.parts('sessions.list', {});
  app.clock.pass(150);
  app.box.cut();
  app.clock.pass(1000);
  expect(app.frames).toHaveLength(2);
  expect(app.closed).toBe(1);
});

test('one that the app closed says nothing more, not even that it is closed', () => {
  const app = new TestApp();
  app.line.close();
  app.box.cut();
  expect(app.parts('sessions.list', {})).toEqual([]);
  expect(app.closed).toBe(0);
});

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
  expect(app.ask('session.page', { session: director, seen: {} }).queue).toEqual([]);

  const small = new TestApp({ partSize: 1 });
  const ids = ['A', 'B'].map((text) =>
    small.command(director, 'session.send', { message: { text }, mode: 'queue' }),
  );
  small.command(director, 'session.send', { message: { text: 'C' }, mode: 'queue' });
  const parts = small.results('session.page', { session: director, seen: {} });
  expect(parts.length).toBeGreaterThan(5);
  // The first was given at once.
  expect(queueOf(parts)).toMatchObject([
    { body: { id: ids[1] } },
    { body: { message: { text: 'C' } } },
  ]);
});

test('a row has the stamp of each value in it, and a changed row is sent whole', () => {
  const app = new TestApp();
  expect(app.row(director)).not.toHaveProperty('stamps');
  const mark = { kind: 'session.mark', session: director } as const;
  const one = app.ask('value.set', {
    ...mark,
    body: { name: 'title', value: 'A' },
    stamp: null,
  });
  expect(app.row(director).stamps).toEqual({ title: one.stamp });
  // What the row gives is enough to change it again.
  const { stamp } = one;
  app.ask('value.set', { ...mark, body: { name: 'title', value: 'B' }, stamp });
  const deleted = { kind: 'session.deleted', session: director, stamp: null } as const;
  app.ask('value.set', { ...deleted, body: { deleted: true } });
  app.ask('value.set', { kind: 'setting', body: { name: 'send', value: 'queue' }, stamp: null });
  const rows = app.live('session');
  expect(rows.map(({ title }) => title)).toEqual(['A', 'B', 'B']);
  expect(rows.at(-1)).toEqual(app.row(director));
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
  for (const to of [network.attic, `${network.attic}-asleep`, 'x'.repeat(22)]) {
    expect(ask(to)).toMatchObject({ ok: false, error: { code: 'away' } });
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
  app.command(director, 'session.send', { message: { text: 'Hello' }, mode: 'steer' });
  const rows = app.live('session').length;
  expect(rows).toBe(app.live('entries').length - 1);
  expect(heard).toEqual(['hello']);
});

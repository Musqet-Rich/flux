import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { first, readAll, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const guide = `${network.harbour}-guide`;

test('lists every session with its owner and state', () => {
  const { sessions } = new TestApp().ask('sessions.list', {});
  const about = sessions.map(({ title, owner, state }) => [title, owner, state?.run]);
  expect(about.slice(0, 4)).toEqual([
    ['Director', network.harbour, 'needs_you'],
    ['Export rounding', network.workshop, 'finished'],
    ['Check the guide', network.harbour, 'finished'],
    ['Sort the old photos', network.attic, 'finished'],
  ]);
  expect(sessions[0]?.state).toMatchObject({ why: 'question' });
  expect(sessions[1]).toMatchObject({ reportsTo: 'director', queued: 0 });
});

const costOf = (name: string): unknown =>
  new TestApp().ask('session.cost', { session: `${network.harbour}-${name}` });

test('the cost of a session whose last turn was cut is only a part of it', () => {
  expect(costOf('cut')).toEqual({ dollars: 0.0125, unpriced: [], partial: true });
  expect(costOf('full')).toEqual({ dollars: null, unpriced: ['odd-1'] });
});

test('there is a session in every state, for every reason, and in every place', () => {
  const app = new TestApp();
  const { sessions } = app.ask('sessions.list', {});
  const all = (pick: (row: SessionRow) => unknown): string[] =>
    [...new Set(sessions.map((row) => String(pick(row))))].toSorted();
  expect(all(({ state }) => state?.run)).toEqual([
    'finished',
    'needs_you',
    'waiting_for_account',
    'working',
  ]);
  const whys = sessions.map(({ state }) => `${String(state?.run)} ${String(state?.why)}`);
  expect([...new Set(whys)].toSorted()).toEqual([
    'finished null',
    'needs_you away',
    'needs_you context_full',
    'needs_you cut',
    'needs_you failed',
    'needs_you held',
    'needs_you no_answer',
    'needs_you other_account',
    'needs_you question',
    'needs_you service',
    'needs_you sign_in',
    'needs_you worktree_failed',
    'waiting_for_account no_account',
    'waiting_for_account service',
    'working null',
  ]);
  expect(all(({ state }) => state?.turn?.how)).toEqual([
    'cut',
    'failed',
    'finished',
    'null',
    'out',
  ]);
  expect(all(({ place }) => place?.place)).toEqual(['settled', 'snoozed', 'undefined']);
  expect(all(({ deleted }) => typeof deleted)).toEqual(['number', 'object']);
  const snoozed = sessions.find(({ place }) => place?.place === 'snoozed');
  expect(snoozed?.place?.until).toBeGreaterThan(app.clock.now());
});

test('one is at work from the start, and in time has finished', () => {
  const app = new TestApp();
  const search = `${network.harbour}-search`;
  expect(app.row(search).state).toMatchObject({ run: 'working', doing: 'turn' });
  app.clock.pass(5000);
  expect(app.row(search).state?.run).toBe('working');
  app.clock.pass(60_000);
  expect(app.row(search).state?.run).toBe('finished');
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

  // The same in one step, for an app that is after an old message.
  const { log, seq } = first(read.slice(0, 1).flat());
  const wanted = first(all.filter(({ kind }) => kind === 'msg.agent'));
  const until = { log: wanted.log, seq: wanted.seq };
  const back = app.ask('session.page', { session: guide, seen: {}, before: { log, seq }, until });
  expect(messages(readAll(back.entries))).toBe(129);
  expect([first(readAll(back.entries)).seq, back.older]).toEqual([wanted.seq, true]);
});

test('gives what is new since, says if that is more than a page, and says if it is behind', () => {
  const app = new TestApp();
  const { seen, entries } = app.ask('session.page', { session: guide, seen: {} });
  const none = app.ask('session.page', { session: guide, seen, newer: true });
  expect(none).toEqual({ entries: [], queue: [], beside: [], seen, older: false });
  const last = first(readAll(entries).toReversed());
  const some = { ...seen, [last.log]: last.seq - 3 };
  const few = app.ask('session.page', { session: guide, seen: some, newer: true });
  expect(few.entries).toEqual(entries.slice(-3));
  expect(few.older).toBe(false);
  expect(app.ask('session.page', { session: guide, seen: {}, newer: true }).older).toBe(true);
  // A page full of messages, with the end of the turn before them: still all there is.
  const { log, seq } = first(readAll(entries));
  const full = app.ask('session.page', {
    session: guide,
    seen: { ...seen, [log]: seq - 2 },
    newer: true,
  });
  expect(full.older).toBe(false);
  expect(first(readAll(full.entries)).seq).toBe(seq - 1);
  const ahead = Object.fromEntries(Object.entries(seen).map(([name, held]) => [name, held + 1]));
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
  expect(app.code('pairing.open', { type: 'app' })).toBe('unsupported');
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
  expect(app.ask('sessions.list', {}).sessions.length).toBeGreaterThan(4);

  const rude = new TestApp();
  const heard: string[] = [];
  const line = rude.box.open({
    frame: ({ type }) => {
      heard.push(type);
    },
    closed: () => {},
  });
  // Neither is a candidate of another format answered.
  line.send({ type: 'hello', version: '3.0.0', features: [], clock: 1, rcFormat: 0 });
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

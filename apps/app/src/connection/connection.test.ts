import { rcFormat } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, other } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from './connection.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; connection: Connection } => {
  const seam = new HandSeam();
  return { seam, connection: new Connection(seam, { version: '3.0.0' }) };
};

test('greets first, asks nothing before the box has greeted, and then says how it stands', () => {
  const { seam, connection } = start();
  void connection.ask('sessions.list', {});
  expect(seam.line.sent).toEqual([
    { type: 'hello', version: '3.0.0', features: [], clock: 1_000_000, rcFormat },
  ]);
  expect(connection.now()).toEqual({ state: 'connecting' });

  seam.line.hello({ version: '3.1.0', features: ['glow'], clock: 1_000_500 });
  expect(connection.now()).toEqual({
    state: 'ready',
    version: '3.1.0',
    features: ['glow'],
    ahead: 500,
  });
  expect(seam.line.asked('sessions.list')).toHaveLength(1);
  seam.line.hello();
  expect(seam.line.asked('sessions.list')).toHaveLength(1);
});

test('says when the state changes, until told to stop', () => {
  const { seam, connection } = start();
  const states: string[] = [];
  const stop = connection.watch(() => {
    states.push(connection.now().state);
  });
  seam.line.hello();
  seam.line.events.closed();
  stop();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  expect(states).toEqual(['ready', 'away']);
});

test('puts an answer in parts together, and asks each question by its own id', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const values = connection.ask('values.list', {});
  const list = connection.ask('sessions.list', {});
  const question = seam.line.last('values.list');
  seam.line.answer(question, { entries: ['a'], boxes: [{ box, awake: true }] }, true);
  seam.line.answer(seam.line.last('sessions.list'), { sessions: [] });
  seam.line.answer(question, { entries: ['b'], boxes: [] });
  await expect(list).resolves.toEqual({ sessions: [] });
  await expect(values).resolves.toEqual({
    entries: ['a', 'b'],
    boxes: [{ box, awake: true }],
  });
});

test('one that is refused, senseless or unanswered leaves the others alone', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const refused = connection.ask('search', { text: 'a' });
  seam.line.refuse(seam.line.last('search'), 'failed');
  const senseless = connection.ask('search', { text: 'b' });
  seam.line.answer(seam.line.last('search'), { hits: 'none' });
  const empty = connection.ask('search', { text: 'd' });
  seam.line.answer(seam.line.last('search'), null, true);
  seam.line.answer(seam.line.last('search'), { hits: [] });
  const silent = connection.ask('search', { text: 'c' });
  const fine = connection.ask('sessions.list', {});
  seam.line.answer(seam.line.last('sessions.list'), { sessions: [] });

  await expect(refused).rejects.toMatchObject({ name: 'AskError', code: 'failed' });
  await expect(senseless).rejects.toMatchObject({ code: 'bad_answer' });
  await expect(empty).rejects.toMatchObject({ code: 'bad_answer' });
  await expect(fine).resolves.toEqual({ sessions: [] });
  vi.advanceTimersByTime(15_000);
  await expect(silent).rejects.toMatchObject({ code: 'no_answer' });
});

test('a slow answer in parts is waited for as long as parts keep coming', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const list = connection.ask('sessions.list', {});
  const question = seam.line.last('sessions.list');
  for (let part = 0; part < 3; part += 1) {
    vi.advanceTimersByTime(14_000);
    seam.line.answer(question, { sessions: [] }, true);
  }
  vi.advanceTimersByTime(14_000);
  seam.line.answer(question, { sessions: [] });
  await expect(list).resolves.toEqual({ sessions: [] });
});

test('asks again on the next line, and forgets the parts of the last one', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const values = connection.ask('values.list', {});
  seam.line.answer(seam.line.last('values.list'), { entries: ['a'], boxes: [] }, true);
  const before = seam.line;
  before.events.closed();
  // Time without a line does not count against the box.
  vi.advanceTimersByTime(500);
  vi.advanceTimersByTime(60_000);
  expect(seam.lines).toHaveLength(2);
  seam.line.hello();
  // The old line has nothing more to say.
  before.answer(before.last('values.list'), { entries: ['late'], boxes: [] });
  seam.line.answer(seam.line.last('values.list'), { entries: ['a', 'b'], boxes: [] });
  await expect(values).resolves.toEqual({ entries: ['a', 'b'], boxes: [] });
});

test('waits longer after each line that never came up, and starts over after one that did', () => {
  const { seam } = start();
  const waits = [500, 1000, 2000, 4000, 8000, 15_000, 15_000];
  for (const [at, wait] of waits.entries()) {
    seam.line.events.closed();
    vi.advanceTimersByTime(wait - 1);
    expect(seam.lines).toHaveLength(at + 1);
    vi.advanceTimersByTime(1);
    expect(seam.lines).toHaveLength(at + 2);
  }
  seam.line.hello();
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  expect(seam.lines).toHaveLength(waits.length + 2);
});

test('refuses a candidate of another format, and looks again later', () => {
  const { seam, connection } = start();
  expect(seam.line.sent[0]).toMatchObject({ rcFormat });
  seam.line.hello({ version: '3.0.0-rc.1', rcFormat: rcFormat + 1 });
  expect(connection.now()).toEqual({ state: 'refused', version: '3.0.0-rc.1' });
  expect(seam.line.isClosed).toBe(true);
  seam.line.events.closed();
  expect(connection.now().state).toBe('refused');
  vi.advanceTimersByTime(15_000);
  seam.line.hello();
  expect(connection.now().state).toBe('ready');
});

test('ignores a topic, a shape and an answer it does not know, and goes on', () => {
  const { seam, connection } = start();
  const heard: string[] = [];
  const stop = connection.hear('boxes', ({ box: name }) => {
    heard.push(name);
  });
  seam.line.live('boxes', { box, awake: true });
  seam.line.hello();
  seam.line.live('weather', { sun: true });
  seam.line.live('boxes', { box: 7 });
  seam.line.live('entries', { entries: ['{', '{"log":1}'] });
  seam.line.answer({ type: 'req', id: 'nobody', method: 'search', params: {} }, {});
  seam.line.live('boxes', { box, awake: false });
  stop();
  seam.line.live('boxes', { box, awake: true });
  expect(heard).toEqual([box]);
});

test('tells a box that asks it something that it answers no questions', () => {
  const { seam } = start();
  seam.line.hello();
  seam.line.events.frame({ type: 'req', id: 'q1', method: 'log.have', params: { logs: {} } });
  expect(seam.line.sent.at(-1)).toMatchObject({
    id: 'q1',
    ok: false,
    error: { code: 'unsupported' },
  });
});

test('a changed value is sent until it is answered, and a newer one comes back with its entry', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const change = { kind: 'setting', body: { name: 'send', value: 'queue' }, stamp: null } as const;
  const changed = connection.set(change);
  vi.advanceTimersByTime(15_000);
  expect(seam.line.asked('value.set')).toHaveLength(2);
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  expect(seam.line.last('value.set').params).toEqual(change);
  const { id } = seam.line.last('value.set');
  const error = { code: 'newer', text: 'changed since', entry: '{"log":"x"}' };
  seam.line.events.frame({ type: 'res', id, ok: false, error });
  await expect(changed).rejects.toMatchObject({ code: 'newer', entry: '{"log":"x"}' });
});

test('asks another box by name', () => {
  const { seam, connection } = start();
  seam.line.hello();
  void connection.ask('detail.get', { sort: 'tools', id: 't1', from: 0 }, other);
  expect(seam.line.last('detail.get').to).toBe(other);
});

test('once closed, nothing is open any more', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const open = connection.ask('sessions.list', {});
  connection.follow(other);
  connection.close();
  await expect(open).rejects.toMatchObject({ code: 'closed' });
  await expect(connection.ask('sessions.list', {})).rejects.toMatchObject({ code: 'closed' });
  expect(seam.line.isClosed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

test.each([
  [
    'while no box can be reached',
    (seam: HandSeam): void => {
      seam.line.events.closed();
    },
  ],
  [
    'while a box is behind',
    (seam: HandSeam): void => {
      seam.line.hello();
      seam.line.refuse(seam.line.last('session.page'), 'behind');
    },
  ],
])('closed %s, it does not try again', (_, happens) => {
  const { seam, connection } = start();
  connection.follow(other);
  happens(seam);
  connection.close();
  expect(vi.getTimerCount()).toBe(0);
});

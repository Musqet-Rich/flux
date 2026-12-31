import { rcFormat } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, other } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from './connection.ts';
import type { Member, Removal, Removed } from './seam.ts';
import { watched } from './watched.ts';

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
  void connection.ask('search', { text: 'x' });
  expect(seam.line.sent).toEqual([
    { type: 'hello', version: '3.0.0', features: [], clock: 1_000_000, rcFormat },
  ]);
  expect(connection.now()).toEqual({ state: 'connecting' });

  seam.line.hello({ version: '3.1.0', features: ['glow'], clock: 1_000_500 });
  expect(connection.now()).toEqual({
    state: 'ready',
    box,
    version: '3.1.0',
    features: ['glow'],
    ahead: 500,
  });
  expect(seam.line.asked('search')).toHaveLength(1);
  seam.line.hello();
  expect(seam.line.asked('search')).toHaveLength(1);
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
  expect(connection.now()).toEqual({
    state: 'refused',
    version: '3.0.0-rc.1',
    isBoxOlder: false,
  });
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

test('once closed, nothing is open any more', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const open = connection.ask('search', { text: 'x' });
  const feed = connection.follow(other);
  const sent = connection.command('session.stop', other, { turn: 't1' });
  connection.close();
  expect(feed.now()).toMatchObject({ state: 'failed', code: 'closed' });
  expect(sent.now()).toEqual({ state: 'no_answer' });
  await expect(open).rejects.toMatchObject({ code: 'closed' });
  await expect(connection.ask('search', { text: 'x' })).rejects.toMatchObject({ code: 'closed' });
  expect(connection.now()).toEqual({ state: 'closed' });
  const stop = connection.command('session.stop', other, { turn: 't1' });
  expect(stop.now()).toEqual({ state: 'refused', code: 'closed' });
  expect(connection.follow(other).now()).toMatchObject({ state: 'failed', code: 'closed' });
  connection.tryNow();
  expect(seam.lines).toHaveLength(1);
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

test('after a box of another format it asks for another one, and rests once there is none', () => {
  const { seam, connection } = start();
  const refuse = (reached: string): void => {
    seam.line.reached = reached;
    seam.line.hello({ rcFormat: 99 });
  };
  refuse('first');
  vi.advanceTimersByTime(500);
  refuse('second');
  vi.advanceTimersByTime(500);
  expect(seam.avoided).toEqual([[], ['first'], ['first', 'second']]);
  // There is no third, so it got the first again.
  refuse('first');
  vi.advanceTimersByTime(14_999);
  expect(seam.lines).toHaveLength(3);
  vi.advanceTimersByTime(1);
  expect(seam.lines).toHaveLength(4);
  seam.line.hello();
  expect(connection.now()).toMatchObject({ state: 'ready', box });
});

test('tries now if it is asked to, once, and only without a line', () => {
  const { seam, connection } = start();
  connection.tryNow();
  expect(seam.lines).toHaveLength(1);
  seam.line.events.closed();
  connection.tryNow();
  connection.tryNow();
  expect(seam.lines).toHaveLength(2);
  vi.advanceTimersByTime(60_000);
  expect(seam.lines).toHaveLength(2);
  seam.line.hello();
  connection.tryNow();
  expect(seam.lines).toHaveLength(2);
});

test('a line that breaks as soon as it is up, again and again, is made less and less often', () => {
  const { seam } = start();
  const waits = [500, 500, 500, 1000, 2000, 4000];
  for (const [at, wait] of waits.entries()) {
    seam.line.hello();
    seam.line.events.closed();
    vi.advanceTimersByTime(wait - 1);
    expect(seam.lines).toHaveLength(at + 1);
    vi.advanceTimersByTime(1);
    expect(seam.lines).toHaveLength(at + 2);
  }
  // One that lasts ends that.
  seam.line.hello();
  vi.advanceTimersByTime(10_000);
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  expect(seam.lines).toHaveLength(waits.length + 2);
});

test('when the page is looked at again, a line that turns out dead is made anew at once', () => {
  const { seam, connection } = start();
  seam.line.hello();
  connection.returned();
  expect(seam.lines).toHaveLength(1);

  const checks: boolean[] = [];
  const { line } = seam;
  Object.assign(line, {
    check: (hasNewNetwork: boolean) => {
      checks.push(hasNewNetwork);
      line.events.closed();
    },
  });
  connection.returned({ hasNewNetwork: true });
  expect(checks).toEqual([true]);
  expect(seam.lines).toHaveLength(2);
  seam.line.events.closed();
  connection.returned();
  expect(seam.lines).toHaveLength(3);
});

test('passes on who is in the network and how to change that, if there is such a thing', () => {
  const { connection } = start();
  expect(connection.members).toBeUndefined();
  expect(connection.membership).toBeUndefined();

  const phone = { id: other.slice(0, 22), type: 'app', through: box, time: 5 } as const;
  const members = watched<readonly Member[]>([phone]);
  const done: Removal[] = [];
  const remove = (removal: Removal): void => {
    done.push(removal);
    members.set([]);
  };
  const membership = { self: phone.id, removed: watched<readonly Removed[]>([]), remove };
  const { open } = new HandSeam();
  const real = new Connection({ open, members, membership }, { version: '3.0.0' });
  expect(real.members?.now()).toEqual([phone]);
  real.membership?.remove({ members: [phone.id], keep: [] });
  expect(done).toEqual([{ members: [phone.id], keep: [] }]);
  expect(real.members?.now()).toEqual([]);
});

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, made } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from './connection.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; connection: Connection; values: () => unknown[] } => {
  const seam = new HandSeam();
  seam.leaves = 'values.list';
  const connection = new Connection(seam, { version: '3.0.0' });
  const values = (): unknown[] => connection.values.now().values.map(({ body }) => body);
  seam.line.hello();
  return { seam, connection, values };
};

// Not about a session, unless one is named.
const entry = (seq: number, kind: string, body: object, more: object = {}): string => {
  const {
    session: _,
    term: __,
    ...rest
  } = JSON.parse(made({ seq, kind, body })) as Record<string, unknown>;
  return JSON.stringify({ ...rest, ...more });
};

const send = (seq: number, value: string): string => entry(seq, 'setting', { name: 'send', value });

const answer = (seam: HandSeam, entries: string[], more = false): void => {
  seam.line.answer(seam.line.last('values.list'), { entries, boxes: [] }, more);
};

const reconnect = (seam: HandSeam): void => {
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
};

const using = { account: 'a' };

test('has the values in force, and each new one in place of the last', () => {
  const { seam, connection, values } = start();
  expect(connection.values.now()).toEqual({ state: 'loading', values: [] });
  answer(seam, [send(1, 'steer'), entry(2, 'account.using', using)]);
  expect(connection.values.now()).toMatchObject({ state: 'ready', values: [{ stamp: 1 }, {}] });
  const theme = { name: 'theme', value: { mode: 'dark' } };
  seam.line.entries(send(3, 'queue'), entry(4, 'setting', theme));
  expect(values()).toEqual([{ name: 'send', value: 'queue' }, using, theme]);
  expect(connection.values.now().values[0]?.stamp).toBe(3);
  // One that comes late, from a box that was asleep, is not in force.
  seam.line.entries(send(2, 'steer'));
  expect(values()).toContainEqual({ name: 'send', value: 'queue' });
});

test('keeps what each box says apart', () => {
  const { seam, values } = start();
  answer(seam, [entry(1, 'account.using', using)]);
  const log = `${'y'.repeat(22)}.run1`;
  seam.line.entries(entry(1, 'account.using', { account: 'b' }, { log }));
  expect(values()).toEqual([using, { account: 'b' }]);
});

test('has every kind of value, and says which box each is from', () => {
  const { seam, connection } = start();
  const other = 'y'.repeat(22);
  const log = `${other}.run1`;
  answer(seam, [
    send(1, 'steer'),
    entry(2, 'account', { id: 'a', name: 'Work', type: 'api', limit: 50 }),
    entry(3, 'account.state', { account: 'a', signedIn: true, readAt: 1 }),
    entry(4, 'account.using', using, { log }),
    entry(5, 'box.info', { version: '3.0.0', features: [] }, { log }),
  ]);
  expect(connection.values.now().values.map((one) => [one.kind, one.box])).toEqual([
    ['setting', box],
    ['account', box],
    ['account.state', box],
    ['account.using', other],
    ['box.info', other],
  ]);
});

test('takes nothing that is about a session, or no value for a screen', () => {
  const { seam, connection } = start();
  answer(seam, []);
  const { now, watch } = connection.values;
  const before = now();
  const changed = vi.fn<() => void>();
  watch(changed);
  seam.line.entries(
    made({ seq: 1 }),
    made({ seq: 2, kind: 'account.using', body: using }),
    entry(3, 'command.result', { id: 'a', state: 'done' }),
    entry(4, 'glow', { on: true }),
  );
  expect(now()).toBe(before);
  expect(changed).not.toHaveBeenCalled();
});

test('what came live before the answer counts if it is the newer', () => {
  const { seam, values } = start();
  answer(seam, [send(2, 'steer')], true);
  seam.line.entries(send(5, 'queue'));
  seam.line.entries(entry(1, 'account.using', { account: 'old' }));
  answer(seam, [entry(3, 'account.using', using)]);
  expect(values()).toEqual([{ name: 'send', value: 'queue' }, using]);
});

test('asks again on each line, and has then what that box has', () => {
  const { seam, connection, values } = start();
  answer(seam, [send(5, 'queue')]);
  seam.line.events.closed();
  expect(connection.values.now().state).toBe('catching_up');
  expect(values()).toHaveLength(1);
  vi.advanceTimersByTime(500);
  seam.line.hello();
  answer(seam, [entry(3, 'account.using', using)]);
  expect(connection.values.now().state).toBe('ready');
  expect(values()).toEqual([using]);
  // Nothing that came live on an earlier line is left over, before the answer or after it.
  seam.line.entries(entry(6, 'setting', { name: 'settle-after', value: 5 }));
  reconnect(seam);
  seam.line.entries(send(7, 'queue'));
  answer(seam, []);
  expect(values()).toEqual([{ name: 'send', value: 'queue' }]);
  reconnect(seam);
  answer(seam, []);
  expect(values()).toEqual([]);
});

test('what one box said before the line broke is not in the answer of the next', () => {
  const { seam, values } = start();
  seam.line.entries(send(5, 'queue'));
  reconnect(seam);
  answer(seam, [send(3, 'steer')]);
  expect(values()).toEqual([{ name: 'send', value: 'steer' }]);
});

test('after a refusal it says so, takes new ones, and asks again after 30 seconds', () => {
  const { seam, connection, values } = start();
  seam.line.refuse(seam.line.last('values.list'), 'failed');
  seam.line.entries(send(1, 'queue'));
  expect(connection.values.now()).toMatchObject({ state: 'failed', code: 'failed' });
  expect(values()).toHaveLength(1);
  vi.advanceTimersByTime(30_000);
  expect(seam.line.asked('values.list')).toHaveLength(2);
  answer(seam, [send(1, 'queue')]);
  expect(connection.values.now()).not.toHaveProperty('code');
  // The box tells of each new one, so there is no need to ask every day.
  vi.advanceTimersByTime(48 * 3_600_000);
  expect(seam.line.asked('values.list')).toHaveLength(2);
  connection.close();
  expect(connection.values.now()).toMatchObject({ state: 'failed', code: 'closed' });
  expect(values()).toHaveLength(1);
});

const answerBoxes = (seam: HandSeam, boxes: object[], more = false): void => {
  seam.line.answer(seam.line.last('values.list'), { entries: [], boxes }, more);
};

const other = 'y'.repeat(22);
const [home, awake, asleep] = [
  { box, awake: true, last: 9 },
  { box: other, awake: true, last: 8 },
  { box: other, awake: false, last: 7 },
];

test('says which boxes are awake, and hears of each that wakes or goes away', () => {
  const { seam, connection } = start();
  const { now, watch } = connection.boxes;
  expect(now()).toEqual({ state: 'loading', boxes: [], leftOut: 0 });
  answerBoxes(seam, [home, asleep]);
  expect(now()).toEqual({ state: 'ready', boxes: [home, asleep], leftOut: 0 });
  const changed = vi.fn<() => void>();
  watch(changed);
  seam.line.live('boxes', awake);
  expect(now()).toEqual({ state: 'ready', boxes: [home, awake], leftOut: 0 });
  seam.line.live('boxes', { box: 7 });
  expect(changed).toHaveBeenCalledOnce();
  seam.line.events.closed();
  expect(now()).toEqual({ state: 'catching_up', boxes: [home, awake], leftOut: 0 });
  vi.advanceTimersByTime(500);
  seam.line.hello();
  answerBoxes(seam, [home]);
  expect(now()).toEqual({ state: 'ready', boxes: [home], leftOut: 0 });
  connection.close();
  expect(now()).toEqual({ state: 'failed', code: 'closed', boxes: [home], leftOut: 0 });
});

test('a box that wakes while the answer is on its way is awake after it, on that line only', () => {
  const { seam, connection } = start();
  answerBoxes(seam, [home, asleep], true);
  seam.line.live('boxes', awake);
  answerBoxes(seam, []);
  expect(connection.boxes.now().boxes).toEqual([home, awake]);
  // Nothing of it is left for the next answer.
  reconnect(seam);
  answerBoxes(seam, [home, asleep]);
  expect(connection.boxes.now().boxes).toEqual([home, asleep]);
  // It woke, the line broke, and it was gone again before there was another.
  reconnect(seam);
  seam.line.live('boxes', awake);
  reconnect(seam);
  answerBoxes(seam, [home, asleep]);
  expect(connection.boxes.now().boxes).toEqual([home, asleep]);
});

test('a box that makes no sense is left out and counted, and the values stand', () => {
  const { seam, connection, values } = start();
  const entries = [send(1, 'queue')];
  seam.line.answer(seam.line.last('values.list'), { entries, boxes: [home, { box: 7 }] });
  expect(connection.boxes.now()).toEqual({ state: 'ready', boxes: [home], leftOut: 1 });
  expect(values()).toEqual([{ name: 'send', value: 'queue' }]);
  reconnect(seam);
  answerBoxes(seam, [home]);
  expect(connection.boxes.now().leftOut).toBe(0);
});

test('a good box takes itself off those left out, and a bad one leaves what there was', () => {
  const { seam, connection } = start();
  const bad = { ...awake, awake: 'yes' };
  answerBoxes(seam, [home, bad]);
  expect(connection.boxes.now()).toEqual({ state: 'ready', boxes: [home], leftOut: 1 });
  seam.line.live('boxes', asleep);
  expect(connection.boxes.now()).toEqual({ state: 'ready', boxes: [home, asleep], leftOut: 0 });
  seam.line.live('boxes', bad);
  expect(connection.boxes.now()).toEqual({ state: 'ready', boxes: [home, asleep], leftOut: 1 });
  expect(seam.line.asked('values.list')).toHaveLength(1);
});

test('what comes while the answer is on its way counts as newer, good or bad', () => {
  const { seam, connection } = start();
  const bad = { ...awake, awake: 'yes' };
  seam.line.live('boxes', bad);
  answerBoxes(seam, [home, asleep]);
  expect(connection.boxes.now()).toEqual({ state: 'ready', boxes: [home, asleep], leftOut: 1 });
  reconnect(seam);
  seam.line.live('boxes', awake);
  answerBoxes(seam, [home, bad]);
  expect(connection.boxes.now()).toEqual({ state: 'ready', boxes: [home, awake], leftOut: 0 });
});

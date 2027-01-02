import type { Frame } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { copyingBox } from '../../test/copying-box.ts';
import { copyingPair } from '../../test/copying-pair.ts';
import { logs } from '../log/test/logs.ts';
import { slowDrive } from '../log/test/slow-drive.ts';

slowDrive();

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

afterEach(() => {
  vi.useRealTimers();
});

const entriesOf = (by: ReturnType<typeof logs.writer>, value = 100_005): Frame => ({
  type: 'live',
  topic: 'entries',
  data: { entries: [by.text('setting', { name: 'compact-at', value })] },
});

test('what one box wrote before and after they met is at the other', () => {
  const { one, two, join, settle } = copyingPair();
  one.writes(1);
  one.writes(2);
  const { ofOne } = join();
  settle();
  expect(two.has()).toBe(100_002);
  two.writes(3);
  settle();
  expect(one.has()).toBe(100_003);
  expect(one.store.held()).toEqual(two.store.held());
  // Live, so nobody had to ask for the last one.
  expect(ofOne.asked()).toEqual(['log.have']);
});

test('what is written while they are apart comes with the next line', () => {
  const { one, two, join, settle } = copyingPair();
  const first = join();
  settle();
  first.cut();
  one.writes(1);
  two.writes(2);
  settle();
  expect([one.has(), two.has()]).toEqual([100_001, 100_002]);
  join();
  settle();
  expect(one.store.held()).toEqual(two.store.held());
  expect(Object.keys(one.store.held())).toHaveLength(2);
});

test('a line that breaks in the middle of copying loses nothing', () => {
  const { one, two, join, settle } = copyingPair();
  for (let at = 1; at <= 3; at += 1) one.writes(at);
  const { ofOne, ofTwo, cut } = join();
  // The question for the page is on its way, and never arrives.
  for (const frame of ofTwo.sent.splice(0)) ofOne.says(frame);
  for (const frame of ofOne.sent.splice(0)) ofTwo.says(frame);
  expect(ofTwo.asked()).toContain('log.page');
  cut();
  expect(two.has()).toBeUndefined();
  join();
  settle();
  expect(two.has()).toBe(100_003);
});

test.each([
  ['does not say that it can', ['pairing'], {}],
  ['is of another release candidate', ['boxes'], { rcFormat: 9999 }],
])('a box that %s is asked nothing, and gets and gives nothing', (_, features, more) => {
  const box = copyingBox('one', ['two']);
  box.writes(1);
  const line = box.line('two');
  line.hello(features, more);
  box.writes(2);
  line.says(entriesOf(logs.writer('two')));
  line.says({ type: 'req', id: 'q1', method: 'log.have', params: { logs: {} } });
  line.says({
    type: 'req',
    id: 'q2',
    method: 'log.page',
    params: { log: box.store.log, after: 0 },
  });
  expect(line.sent).toMatchObject([
    { type: 'res', id: 'q1', ok: false, error: { code: 'unsupported' } },
    { type: 'res', id: 'q2', ok: false, error: { code: 'unsupported' } },
  ]);
  expect(box.has()).toBe(100_002);
  expect(Object.keys(box.store.held())).toEqual([box.store.log]);
});

test('before its hello a box is asked nothing and not believed', () => {
  const box = copyingBox('one', ['two']);
  const line = box.line('two');
  line.says(entriesOf(logs.writer('two')));
  box.writes(1);
  expect(line.sent).toEqual([]);
  expect(Object.keys(box.store.held())).toEqual([box.store.log]);
});

test('an app that says and asks what boxes do changes nothing', () => {
  const box = copyingBox('one', ['two']);
  const line = box.line('phone', 'app');
  line.hello();
  line.says(entriesOf(logs.writer('two')));
  line.says({ type: 'req', id: 'q', method: 'log.have', params: { logs: {} } });
  expect(line.sent).toMatchObject([{ id: 'q', ok: false }]);
  expect(box.store.held()).toEqual({});
});

test('the clock of the other box is known before its entries are read', () => {
  const box = copyingBox('one', ['two']);
  const line = box.line('two');
  line.hello(['boxes'], { clock: Date.UTC(2026, 0, 15, 15) });
  expect(logs.table(box.world.folder, 'clocks')).toEqual([
    { box: logs.boxId('two'), ahead: 180 * MINUTE },
  ]);
});

test('of two lines to one box one is asked, and both are heard', () => {
  const box = copyingBox('one', ['two']);
  const [first, second] = [box.line('two'), box.line('two')];
  first.hello();
  second.hello();
  expect([first.asked(), second.asked()]).toEqual([['log.have'], []]);
  const by = logs.writer('two');
  second.says(entriesOf(by, 100_001));
  first.says(entriesOf(by, 100_002));
  expect(box.has()).toBe(100_002);
  // The one that nobody was asked on ends, and nothing is to be done.
  second.ends();
  expect(first.asked()).toEqual(['log.have']);
});

test('if the line ends on which it was asked, all is asked again on the other', () => {
  const { one, two, join, settle } = copyingPair();
  one.writes(1);
  const first = join();
  const second = join();
  expect(second.ofTwo.asked()).toEqual([]);
  first.cut();
  expect(second.ofTwo.asked()).toEqual(['log.have']);
  settle();
  expect(two.has()).toBe(100_001);
});

test('an answer counts once, and only on the line of its question', () => {
  const box = copyingBox('one', ['two']);
  const [line, other] = [box.line('two'), box.line('two')];
  line.hello();
  other.hello();
  const [question] = line.sent as [Extract<Frame, { type: 'req' }>];
  const result = { logs: { [logs.writer('two').log]: 3 } };
  const answer: Frame = { type: 'res', id: question.id, ok: true, result };
  other.says(answer);
  line.says({ ...answer, id: 'made-up' });
  expect(line.asked()).toEqual(['log.have']);
  line.says(answer);
  expect(line.asked()).toEqual(['log.have', 'log.page']);
  const [, page] = line.sent as [Frame, Extract<Frame, { type: 'req' }>];
  line.says({ type: 'res', id: page.id, ok: false, error: { code: 'failed', text: 'no' } });
  line.says({ ...answer, id: page.id, result: { entries: [logs.writer('two').text('odd', {})] } });
  expect(box.store.held()).toEqual({});
});

test('on a full disk the line stays, it is said once, and all comes when there is room', () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { one, two, join, settle } = copyingPair();
  two.disk.isFull = true;
  one.writes(1);
  join();
  settle();
  one.writes(2);
  settle();
  vi.advanceTimersByTime(3 * MINUTE);
  settle();
  expect(two.has()).toBeUndefined();
  expect(two.warnings).toEqual([expect.stringContaining('the disk is full')]);
  two.disk.isFull = false;
  vi.advanceTimersByTime(MINUTE);
  settle();
  expect(two.has()).toBe(100_002);
  expect(two.warnings).toHaveLength(1);
});

test('a disk that is full once more is said once more, and not for a new line', () => {
  const { one, two, join, settle } = copyingPair();
  const first = join();
  settle();
  two.disk.isFull = true;
  one.writes(1);
  settle();
  first.cut();
  join();
  settle();
  expect(two.warnings).toHaveLength(1);
  two.disk.isFull = false;
  one.writes(2);
  settle();
  two.disk.isFull = true;
  one.writes(3);
  settle();
  expect(two.warnings).toHaveLength(2);
});

test('entries that are none do no harm', () => {
  const box = copyingBox('one', ['two']);
  const line = box.line('two');
  line.hello();
  line.says({ type: 'live', topic: 'entries', data: { entries: 7 } });
  line.says({ type: 'live', topic: 'weather', data: { entries: [] } });
  line.says(entriesOf(logs.writer('two')));
  expect(box.has()).toBe(100_005);
});

test('what was too much for one day is asked for on the next', () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { one, two, join, settle } = copyingPair();
  const { ofTwo } = join();
  settle();
  const before = two.disk.looks;
  vi.advanceTimersByTime(5 * MINUTE);
  expect(two.disk.looks).toBe(before);
  two.passes(DAY / 2);
  vi.advanceTimersByTime(MINUTE);
  const after = two.disk.looks;
  expect(after).toBeGreaterThan(before);
  vi.advanceTimersByTime(5 * MINUTE);
  expect(two.disk.looks).toBe(after);
  expect(ofTwo.sent).toEqual([]);
  expect(one.warnings).toEqual([]);
});

test('a box that reaches nobody has no clock', () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { join, one } = copyingPair();
  expect(vi.getTimerCount()).toBe(0);
  const { cut } = join();
  expect(vi.getTimerCount()).toBe(2);
  cut();
  expect(vi.getTimerCount()).toBe(0);
  join();
  one.close();
  expect(vi.getTimerCount()).toBe(1);
});

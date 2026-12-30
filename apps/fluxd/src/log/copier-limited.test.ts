// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { Boxes } from './test/boxes.ts';
import { testBoxes } from './test/boxes.ts';
import { logs } from './test/logs.ts';
import type { Net } from './test/net.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const [a, l] = [logs.boxId('a'), logs.limited];

let boxes: Boxes;
let lines: Net;
beforeEach(() => {
  boxes = testBoxes();
  ({ lines } = boxes);
});
afterEach(() => {
  boxes.close();
});

test('a limited member gives its own logs, gets nobody else’s, and asks for nothing', () => {
  const [one, two] = [boxes.start(a), boxes.start(l)];
  boxes.write(one, 1);
  two.store.append([{ kind: 'box.info', body: { version: '3', features: [] } }]);
  logs.give(two.store, logs.writer('c').text('later', {}));
  lines.join(a, l);
  lines.settle();
  expect(one.store.held()).toEqual({ [one.store.log]: 1, [two.store.log]: 1 });
  expect(two.store.last(one.store.log)).toBe(0);
  expect([boxes.asked('log.have', l), boxes.asked('log.page', l)]).toEqual([[], []]);
  two.copier.wrote(
    two.store.append([{ kind: 'box.info', body: { version: '3.1', features: [] } }]),
  );
  boxes.write(one, 2);
  lines.settle();
  expect(one.store.last(two.store.log)).toBe(2);
  expect(two.store.last(one.store.log)).toBe(0);
  expect(boxes.told()).toEqual([a]);
  // It may not ask, even if it tries.
  expect(one.copier.have(l, { logs: {} })).toBeNull();
  expect(one.copier.page(l, { log: one.store.log, after: 0 })).toBeNull();
  // Nor does it show what it was given of others.
  expect(two.copier.page(a, { log: logs.writer('c').log, after: 0 })).toEqual({ entries: [] });
});

test('a limited member does not hear of what came from others', () => {
  const one = boxes.start(a);
  const by = logs.writer('c');
  lines.join(a, l);
  lines.join(a, logs.boxId('b'));
  one.copier.have(logs.boxId('b'), { logs: { [by.log]: 1 } });
  lines.sent.length = 0;
  const ask = { method: 'log.page' as const, params: { log: by.log, after: 0 } };
  one.copier.answered(logs.boxId('b'), ask, { entries: [by.text('later', {})] });
  expect(one.store.last(by.log)).toBe(1);
  expect(lines.sent).toEqual([]);
});

test('nothing a limited member brings of others is taken', () => {
  const one = boxes.start(a);
  lines.join(a, l);
  const by = logs.writer('c');
  one.copier.told(l, [by.text('setting', { name: 'send', value: 'queue' })]);
  expect(one.store.held()).toEqual({});
  const claim = { method: 'log.have' as const, params: { logs: {} } };
  one.copier.answered(l, claim, { logs: { [by.log]: 7 } });
  expect(boxes.asked('log.page')).toEqual([]);
  expect(one.copier.isCaughtUp(l)).toBe(true);
});

test('a limited member that was put back to a backup is given its own entries, page by page', () => {
  const [one, two] = [boxes.start(a), boxes.start(l)];
  const old = [logs.writer('limited', 'x'), logs.writer('limited', 'y')];
  const texts = old.map((by) =>
    Array.from({ length: 5 }, () => by.text('later', { filling: 'x'.repeat(100_000) })),
  );
  logs.give(one.store, ...texts.flat());
  logs.give(two.store, ...texts.flat().slice(0, 2));
  lines.join(a, l);
  lines.settle();
  expect(two.store.held()).toEqual(one.store.held());
  expect(boxes.asked('give', a).length).toBeGreaterThan(3);
});

test('a limited member does not say which logs of others it holds', () => {
  const two = boxes.start(l);
  logs.give(two.store, logs.writer('c').text('later', {}));
  two.store.append([{ kind: 'box.info', body: { version: '3', features: [] } }]);
  lines.join(a, l);
  expect(two.copier.have(a, { logs: {} })).toEqual({ logs: { [two.store.log]: 1 } });
});

test('what a limited member has shown since is not given to it again', () => {
  const one = boxes.start(a);
  const by = logs.writer('limited');
  const texts = [1, 2, 3].map(() => by.text('later', {}));
  logs.give(one.store, ...texts);
  lines.join(a, l);
  one.copier.told(l, texts);
  const ask = { method: 'give' as const, params: { own: texts.slice(0, 1) } };
  one.copier.answered(l, ask, {});
  expect(boxes.asked('give')).toEqual([]);
});

test('if what it lost begins with a damaged entry, nothing is given', () => {
  const one = boxes.start(a);
  const by = logs.writer('limited');
  logs.give(one.store, by.text('later', {}), by.text('later', {}));
  logs.edit(one.world.folder, "UPDATE entries SET text = '{' WHERE seq = 1");
  lines.join(a, l);
  one.copier.answered(l, { method: 'log.have', params: { logs: {} } }, { logs: {} });
  expect(boxes.asked('give')).toEqual([]);
});

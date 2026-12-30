// @full-writes
import { beforeEach, expect, test } from 'vitest';

import type { Copier } from './copier.ts';
import type { LogStore } from './log-store.ts';
import type { Boxes } from './test/boxes.ts';
import { testBoxes } from './test/boxes.ts';
import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// All boxes are asked again for a damaged entry once one is removed that had not answered. An answer
// that was still under way then says nothing of what its box has got since.

const [a, b, c] = ['a', 'b', 'c'].map((name) => logs.boxId(name)) as [string, string, string];
const by = logs.writer('gone');
const texts = Array.from({ length: 3 }, (_, at) => by.text('later', { at }));

let boxes: Boxes;
let world: LogWorld;
let store: LogStore;
let copier: Copier;
let others: string[];
// The second of three entries is damaged.
beforeEach(() => {
  boxes = testBoxes();
  world = logs.world();
  store = world.open({ box: a });
  others = [b, c];
  copier = boxes.lines.add(a, store, boxes.isFull, () => others);
  logs.give(store, ...texts);
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE seq = 2`);
  store.after(by.log, 0);
  return () => {
    boxes.close();
    world.close();
  };
});

test('an answer from before the others were asked again does not count', () => {
  const two = boxes.start(b);
  const { page } = two.copier;
  const answers: unknown[] = [];
  two.copier.page = (...asked) => {
    // It has none, but before that is heard, it gets one from c, and c is removed.
    const answer = page(...asked);
    answers.push(answer);
    two.store.take(texts);
    others.splice(1);
    copier.resume();
    return answer;
  };
  boxes.lines.join(a, b);
  boxes.lines.settle();
  expect(answers[0]).toMatchObject({ entries: [] });
  expect(store.after(by.log, 0)).toEqual(texts);
  expect(store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 0 });
});

test('asked again in the same connection, its second answer counts', () => {
  boxes.start(b);
  boxes.lines.join(a, b);
  boxes.lines.settle();
  expect(store.odd()).toEqual({ senseless: 0, damaged: 1, lost: 0 });
  // It never answered.
  others.splice(1);
  copier.resume();
  boxes.lines.settle();
  expect(store.odd()).toEqual({ senseless: 0, damaged: 0, lost: 1 });
});

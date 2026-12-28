import { expect, onTestFinished, test } from 'vitest';

import { testBoxes } from './test/boxes.ts';
import { logs } from './test/logs.ts';

// All boxes are asked again for a damaged entry once one is removed that had not answered. An answer
// that was still under way then says nothing of what its box has got since.

test('an answer from before the others were asked again does not count', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((name) => logs.boxId(name)) as [string, string, string];
  const boxes = testBoxes();
  onTestFinished(boxes.close);
  const others = [b, c];
  const world = logs.world();
  onTestFinished(world.close);
  const store = world.open({ box: a });
  const copier = boxes.lines.add(a, store, boxes.isFull, () => others);
  const by = logs.writer('gone');
  const texts = Array.from({ length: 3 }, (_, at) => by.text('later', { at }));
  logs.give(store, ...texts);
  logs.edit(world.folder, `UPDATE entries SET text = '{' WHERE seq = 2`);
  store.after(by.log, 0);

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

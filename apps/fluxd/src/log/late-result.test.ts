import { entry } from '@flux/protocol';
import { expect, onTestFinished, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import { testBoxes } from './test/boxes.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// The one thing in which two boxes that have everything may differ for good (1-log, 3.7).

const day = 24 * 60 * 60 * 1000;

test('a result that comes when its command is erased already stays, and matters to nobody', () => {
  const [a, b] = [logs.boxId('a'), logs.boxId('b')];
  const boxes = testBoxes();
  onTestFinished(boxes.close);
  const start = (box: string): LogStore => {
    const world = logs.world();
    onTestFinished(world.close);
    const store = world.open({ box, now: () => 8 * day });
    boxes.lines.add(box, store, boxes.isFull);
    return store;
  };
  const [one, two] = [start(a), start(b)];
  const session = logs.session('gone');
  const by = logs.writer('gone');
  const args = { message: { text: 'hello' }, mode: 'queue' };
  const sent = {
    id: 'c',
    to: session,
    name: 'session.send',
    args,
    by: `app:${logs.boxId('app')}`,
    until: 7 * day,
  };
  const texts = [
    by.text('command', sent),
    by.text('session.deleted', { deleted: true }, { session }),
  ];
  for (const store of [one, two]) logs.give(store, ...texts);

  // While they are apart, one box acts on the command, and the other erases it.
  const [result] = two.append([{ kind: 'command.result', body: { id: 'c', state: 'done' } }]);
  expect(one.erase(session)).toBe(true);
  boxes.lines.join(a, b);
  boxes.lines.settle();
  expect(two.erase(session)).toBe(true);
  boxes.lines.cut(a, b);
  boxes.lines.join(a, b);
  boxes.lines.settle();

  expect(one.after(two.log, 0)).toEqual([result?.text]);
  expect(two.after(two.log, 0)).toEqual([entry.writeHole(two.log, 1)]);
  expect(one.held()).toEqual(two.held());
  for (const store of [one, two]) {
    expect([store.command('c'), store.openCommands(), store.toErase()]).toEqual([
      undefined,
      [],
      [],
    ]);
  }
});

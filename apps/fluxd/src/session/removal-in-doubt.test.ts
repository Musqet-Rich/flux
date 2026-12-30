import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { type RemovalWorld, removalWorld } from '../../test/removal-world.ts';
import { rounds } from '../../test/rounds.ts';

const press = ({ step }: RemovalWorld): boolean => {
  const asked = step.removal.step({ command: 'c1' });
  asked?.after();
  return asked !== undefined;
};

test('nothing begins while a turn is in the way, on another box, or once fluxd ends', async () => {
  const all = await removalWorld();
  all.now.isFree = false;
  expect(press(all)).toBe(false);
  all.now.isFree = true;
  all.take(APP, 2);
  expect(press(all)).toBe(false);
  all.take(BOX, 3);
  await all.step.close();
  expect(press(all)).toBe(false);
  expect(all.looked).toEqual([]);
});

test('a command in the terminal keeps it, also one that starts while it is looked at', async () => {
  const all = await removalWorld();
  all.commandsIn.add(all.folder);
  expect(press(all)).toBe(false);
  all.commandsIn.clear();
  expect(press(all)).toBe(true);
  all.found([]);
  await rounds();
  all.commandsIn.add(all.folder);
  all.found([]);
  await rounds();
  expect(all.did).toEqual([]);
  expect(all.state(all.session)).toMatchObject({ folder: all.folder });
  const text = 'The worktree was not removed. A command in the terminal still runs in it.';
  expect(all.bodies('note')).toMatchObject([{ text }]);
});

test('a session that went to another box meanwhile keeps it, and only the command is answered', async () => {
  const all = await removalWorld();
  expect(press(all)).toBe(true);
  all.take(APP, 2);
  all.found([]);
  await rounds();
  expect(all.calls).toEqual(['over']);
  expect(all.bodies('note')).toEqual([]);
  expect(all.bodies('command.result')).toMatchObject([{ id: 'c1', state: 'failed' }]);
});

test('it is written for the time that this box has the session now', async () => {
  const all = await removalWorld();
  const { session, folder } = all;
  all.take(APP, 2);
  all.take(BOX, 3);
  all.change({ folder, branch: 'topic', run: 'finished', doing: 'none' });
  press(all);
  all.found([]);
  await rounds();
  all.found([]);
  await rounds();
  expect(all.did).toEqual(['take', 'clear', 'forget']);
  expect(all.state(session)).toMatchObject({ folder: null });
});

test('if git cannot say, the reason is given', async () => {
  const all = await removalWorld();
  press(all);
  all.found(new Error('hunter2'));
  await rounds();
  const [note] = all.bodies('note');
  expect(note?.text).toMatch(/^The worktree was not removed\. Something went wrong on this box/u);
  expect(all.bodies('command.result')).toMatchObject([{ id: 'c1', state: 'failed' }]);
  expect(all.calls).toEqual(['over']);
});

test.each([[[]], ['It has changes.']])(
  'once fluxd ends, what the first look finds (%j) is not told and ends nothing',
  async (found) => {
    const all = await removalWorld();
    press(all);
    const closing = all.step.close();
    all.found(found);
    await closing;
    expect([all.calls, all.bodies('note')]).toEqual([['over'], []]);
  },
);

import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';

import type { Person } from '../test/people.ts';
import { added, person, removed } from '../test/people.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { whenLogIsFull } from '../test/when-log-is-full.ts';
import type { Box } from './open-box.ts';
import { openBox } from './open-box.ts';

const [a, c] = await Promise.all([person(), person()]);

let folder = '';
let box: Box;
beforeEach(async () => {
  folder = await tempFolder();
  box = await openBox(folder);
  return () => {
    box.close();
  };
});

// A setting counts from a full box only.
const setting = (by: Person, value: number, seq = 1): string =>
  JSON.stringify({
    log: `${by.id}.x`,
    seq,
    stamp: value,
    time: 1,
    kind: 'setting',
    body: { name: 'compact-at', value },
  });
const inForce = (): unknown[] => box.log.store.values('setting').map(({ body }) => body.value);

test('is open with the box, and there again after a restart', async () => {
  await box.members.add({ key: a.key, type: 'full' });
  expect(box.log.store.take([setting(a, 100_001)])).toEqual(['taken']);
  box.close();
  box = await openBox(folder);
  expect(inForce()).toEqual([100_001]);
});

test('what a box wrote counts once it is known as a full one, and not before', async () => {
  box.log.store.take([setting(a, 100_001), setting(c, 100_002)]);
  expect(inForce()).toEqual([]);
  await box.members.add({ key: c.key, type: 'limited' });
  expect(inForce()).toEqual([]);
  await box.members.add({ key: a.key, type: 'full' });
  expect(inForce()).toEqual([100_001]);
});

test('after a removal, at this box or by another, what it had given still counts', async () => {
  await box.members.add({ key: a.key, type: 'full' });
  await box.members.add({ key: c.key, type: 'full' });
  box.log.store.take([setting(a, 100_001)]);
  await box.members.take([{ from: c.id, texts: [removed(a)] }]);
  expect(box.members.standing(a.id)).toBe('removed');
  expect(inForce()).toEqual([100_001]);
  // Also what another box brings of it later (1-log, 3.8).
  box.log.store.take([setting(a, 100_005, 2), setting(c, 100_003)]);
  expect(inForce()).toEqual([100_005]);
  box.members.remove(c.id);
  expect(inForce()).toEqual([100_005]);
  box.close();
  box = await openBox(folder);
  expect(inForce()).toEqual([100_005]);
});

test('nobody can make it leave out what a full box wrote', async () => {
  await box.members.add({ key: a.key, type: 'full' });
  await box.members.add({ key: c.key, type: 'full' });
  box.log.store.take([setting(a, 100_001)]);
  await box.members.take([{ from: c.id, texts: [added(a, c, { type: 'limited' })] }]);
  expect(inForce()).toEqual([100_001]);
  box.close();
  box = await openBox(folder);
  expect(inForce()).toEqual([100_001]);
});

test('on a full disk the member is one all the same, and the log follows later', async () => {
  box.log.store.take([setting(a, 100_001)]);
  await whenLogIsFull(async () => {
    await box.members.add({ key: a.key, type: 'full' });
    expect(box.members.standing(a.id)).toBe('served');
    expect(box.log.catchUp()).toBe(false);
    expect(inForce()).toEqual([]);
  });
  expect(box.log.catchUp()).toBe(true);
  expect(inForce()).toEqual([100_001]);
});

test('a log that is something else stops the start with a plain message', async () => {
  box.close();
  rmSync(join(folder, 'log.db'));
  const other = new DatabaseSync(join(folder, 'log.db'));
  other.exec('CREATE TABLE theirs (x)');
  other.close();
  await expect(openBox(folder)).rejects.toMatchObject({
    name: 'StartError',
    message: expect.stringContaining('is not a log of Flux 3') as string,
  });
  // Nor does the folder stay locked.
  await expect(openBox(folder)).rejects.not.toThrow('another fluxd');
});

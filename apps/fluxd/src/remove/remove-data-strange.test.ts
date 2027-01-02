import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { type CutOffMove, movingWorld } from '../../test/moving-world.ts';
import { type Removal, type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { serviceLeft } from '../../test/service-left.ts';

// `fluxd remove --with-data` where something in the data folder or beside it is not as fluxd made it: what
// fluxd did not write stays, and no link is ever followed.

let [installer, fluxd] = ['', ''];
beforeAll(async () => {
  [installer, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    bundled('src/index.ts', version),
  ]);
});

const put = (path: string, text = 'x'): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const removeData = (world: RemoveWorld, env = {}): Promise<Removal> =>
  world.remove({ isWithData: true, askForGood: () => Promise.resolve(true), env });

test('what fluxd does not write stays and is named, before the question and at the end', async () => {
  const world = await removeWorld(installer);
  const { data } = world;
  const aside = `${data}.aside-1`;
  put(join(aside, 'key'), `{"id":"${'b'.repeat(22)}"}`);
  const [copy, picture] = [join(data, 'key.copy'), join(aside, 'picture')];
  // The last one is a folder under the name of a file of fluxd's.
  const mine = [copy, picture, join(data, 'letters'), join(data, 'push.db')];
  put(join(data, 'letters', 'one'));
  put(join(data, 'push.db', 'one'));
  for (const path of [copy, picture]) put(path);
  const { code, screen } = await removeData(world);
  expect(code).toBe(1);
  const [before = '', after = ''] = screen.split('fluxd and its data are removed.');
  for (const path of mine) {
    expect(existsSync(path)).toBe(true);
    expect(before).toContain(`\n  ${path}\n`);
    expect(after).toContain(`\n  ${path}\n`);
  }
  expect(readdirSync(data).toSorted()).toEqual(['key.copy', 'letters', 'push.db']);
  expect(readdirSync(aside)).toEqual(['picture']);
});

test('a link is never followed, at a name of fluxd or within what goes', async () => {
  const world = await removeWorld(installer);
  const { data, home } = world;
  const elsewhere = join(home, 'elsewhere');
  put(join(elsewhere, 'one'));
  symlinkSync(elsewhere, join(data, 'attachments'));
  mkdirSync(join(data, 'notes'));
  symlinkSync(elsewhere, join(data, 'notes', 'link'));
  symlinkSync(elsewhere, `${data}.aside-1`);
  symlinkSync(elsewhere, join(data, 'files'));
  const { code, screen } = await removeData(world);
  expect(code).toBe(1);
  expect(readFileSync(join(elsewhere, 'one'), 'utf8')).toBe('x');
  for (const name of ['attachments', 'files'])
    expect(screen).toContain(`\n  ${join(data, name)}\n`);
  expect(readdirSync(data).toSorted()).toEqual(['attachments', 'files']);
  expect(existsSync(`${data}.aside-1`)).toBe(true);
});

test('a data folder behind a link goes, and the link is named', async () => {
  const world = await removeWorld(installer);
  const { data, home } = world;
  const real = join(home, 'disk', 'data');
  mkdirSync(dirname(real));
  renameSync(data, real);
  symlinkSync(real, data);
  const { code, screen } = await removeData(world);
  expect(code).toBe(0);
  expect(screen).toContain(`\n  the box in ${real}: `);
  expect(screen).toContain(`\n${real} is gone.\n${data} is a link to it, and leads nowhere now.`);
  expect([existsSync(real), existsSync(dirname(real))]).toEqual([false, true]);
});

test('the data folder of the service goes, and another one stays', async () => {
  const world = await removeWorld(installer);
  const data = join(world.home, 'my data');
  put(join(data, 'key'), readFileSync(join(world.data, 'key'), 'utf8'));
  serviceLeft(world, { FLUXD_DATA: data });
  expect(await removeData(world)).toMatchObject({ code: 0 });
  expect(existsSync(data)).toBe(false);
  expect(existsSync(join(world.data, 'key'))).toBe(true);
});

test('a box that has lost its key goes by its list', async () => {
  const world = await removeWorld(installer);
  const list = Buffer.alloc(100);
  list.write('SQLite format 3\0', 0);
  list.write('FLXM', 68);
  rmSync(join(world.data, 'key'));
  writeFileSync(join(world.data, 'members.db'), list);
  const { code, screen } = await removeData(world);
  expect(code).toBe(0);
  expect(screen).not.toContain('members remove');
  expect(existsSync(world.data)).toBe(false);
});

test('one that was set aside goes, where no other took its place', async () => {
  const other = await removeWorld(installer);
  renameSync(other.data, `${other.data}.aside-1`);
  mkdirSync(other.data);
  expect(await removeData(other)).toMatchObject({ code: 0 });
  expect(other.made()).toEqual([]);
});

test.each<[string, CutOffMove]>([
  ['set aside, the key is still in', { isBack: false, hasBox: true, isMoved: false }],
  ['set aside, the key is out', { isBack: false, hasBox: true, isMoved: true }],
  ['put back, the key is not in yet', { isBack: true, hasBox: false, isMoved: false }],
  ['put back for another, the key is in', { isBack: true, hasBox: true, isMoved: true, which: 2 }],
])('a move that was cut off, %s: all parts of each box go', async (_, how) => {
  const world = await movingWorld.cutOff(installer, fluxd, how);
  const { screen } = await removeData(world);
  expect(screen).toContain('fluxd and its data are removed.');
  for (const name of ['key', 'members.db']) expect(movingWorld.foldersOf(world, name)).toEqual({});
  // Something that is no worktree of fluxd's.
  expect(world.made().filter((name) => name.startsWith('.fluxd'))).toEqual([
    '.fluxd',
    '.fluxd/worktrees',
    '.fluxd/worktrees/one',
  ]);
});

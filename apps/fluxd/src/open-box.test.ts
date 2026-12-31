// @full-writes
import { chmod, copyFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { added, person } from '../test/people.ts';
import { filesIn, tempFolder } from '../test/temp-folder.ts';
import { whenListIsFull } from '../test/when-list-is-full.ts';
import { openBox } from './open-box.ts';
import { StartError } from './start-error.ts';

const start = async (folder: string): Promise<string> => {
  const box = await openBox(folder);
  box.close();
  return box.id;
};

test('is the same box at every start, a full one and its own first member', async () => {
  const folder = await tempFolder();
  const first = await openBox(folder, () => 5);
  expect(first.members.all()).toEqual([
    {
      id: first.id,
      key: first.pair.publicKey,
      type: 'full',
      through: [first.id],
      heard: 5,
      standing: 'served',
      namedBy: [],
    },
  ]);
  first.close();
  const second = await openBox(folder);
  expect(second.id).toBe(first.id);
  expect(second.pair.publicKey).toBe(first.pair.publicKey);
  expect(second.members.all()).toEqual(first.members.all());
  second.close();
});

test('only the operator can read its files, also after somebody opened them up', async () => {
  const folder = await tempFolder();
  const modes = (): Promise<number[]> =>
    Promise.all(
      ['key', 'members.db', 'fluxd.lock'].map(
        async (name) => (await stat(join(folder, name))).mode % 0o1000,
      ),
    );
  await start(folder);
  expect(await modes()).toEqual([0o600, 0o600, 0o600]);
  await chmod(join(folder, 'key'), 0o644);
  await chmod(join(folder, 'members.db'), 0o644);
  await start(folder);
  expect(await modes()).toEqual([0o600, 0o600, 0o600]);
});

test('what a killed start left of the lock is no trouble, and a lock leaves nothing beside it', async () => {
  const folder = await tempFolder();
  await writeFile(join(folder, 'fluxd.lock'), '');
  await writeFile(join(folder, 'fluxd.lock-journal'), Buffer.alloc(512));
  await start(folder);
  const clean = await tempFolder();
  const box = await openBox(clean);
  const files = (await filesIn(clean)).filter((name) => !name.startsWith('log.db'));
  expect(files.toSorted()).toEqual(['data-format', 'fluxd.lock', 'key', 'members.db']);
  box.close();
});

test('its private key cannot be copied out', async () => {
  const box = await openBox(await tempFolder());
  expect(box.pair.privateKey.extractable).toBe(false);
  box.close();
});

test('a second one on the folder stops and says so, and the first goes on', async () => {
  const folder = await tempFolder();
  const first = await openBox(folder);
  await expect(openBox(folder)).rejects.toThrow('another fluxd is running');
  await expect(openBox(folder)).rejects.toThrow(StartError);
  first.close();
  expect(await start(folder)).toBe(first.id);
});

test.each([
  ['key', 'has no key any more'],
  ['members.db', 'has no member list any more'],
])('stops if %s is gone, and makes no new one', async (name, message) => {
  const folder = await tempFolder();
  const id = await start(folder);
  await rename(join(folder, name), join(folder, 'aside'));
  await expect(openBox(folder)).rejects.toThrow(message);
  // Nor the next time.
  await expect(openBox(folder)).rejects.toThrow(message);
  await rename(join(folder, 'aside'), join(folder, name));
  expect(await start(folder)).toBe(id);
});

test('a key that cannot be read is not one that is missing', async () => {
  const folder = await tempFolder();
  await mkdir(join(folder, 'key'));
  await expect(openBox(folder)).rejects.toThrow('cannot be read: EISDIR');
});

test('stops if the key is of another box', async () => {
  const [one, other] = [await tempFolder(), await tempFolder()];
  await start(one);
  await start(other);
  await copyFile(join(other, 'key'), join(one, 'key'));
  await expect(openBox(one)).rejects.toThrow('two different boxes');
});

// From the id at the start to the last character of the key.
test.each([9, 20, 45, -40, -10, -3])(
  'a wrong bit in the key stops the start, and nothing of it is said (at %i)',
  async (at) => {
    const folder = await tempFolder();
    const path = join(folder, 'key');
    await start(folder);
    const text = await readFile(path);
    const { key } = JSON.parse(text.toString()) as { key: string };
    const spot = (at + text.length) % text.length;
    text.writeUInt8(text.readUInt8(spot) ^ 2, spot);
    await writeFile(path, text);
    const error = await openBox(folder).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(StartError);
    expect(String(error)).toContain('is damaged');
    expect(String(error)).not.toContain(key.slice(-20, -12));
    expect(error).not.toHaveProperty('cause');
  },
);

test.each(['', '{', 'null', '5', '{"id":5,"key":"x"}', '{"id":"x"}'])(
  'a key file that says %j stops the start',
  async (text) => {
    const folder = await tempFolder();
    await start(folder);
    await writeFile(join(folder, 'key'), text);
    await expect(openBox(folder)).rejects.toThrow('is damaged');
  },
);

test('says to the operator that a member gives another one a new type', async () => {
  const warn = vi.fn<(sentence: string) => void>();
  const box = await openBox(await tempFolder(), () => 5, warn);
  const [a, t] = [await person(), await person()];
  await box.members.add({ key: a.key, type: 'full' });
  await box.members.add({ key: t.key, type: 'full' });
  await box.members.take([{ from: t.id, texts: [added(a, t, { type: 'limited' })] }]);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining(`gives member ${a.id} another type`));
  box.close();
});

test('nothing is printed about the key', async () => {
  const said = ['log', 'info', 'warn', 'error'] as const;
  const spies = said.map((name) => vi.spyOn(console, name));
  await start(await tempFolder());
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

test('without room for the member list, it says that fluxd cannot start, and later it can', async () => {
  const folder = await tempFolder();
  await whenListIsFull(async () => {
    await expect(openBox(folder)).rejects.toMatchObject({
      name: 'StartError',
      message: expect.stringMatching(/^fluxd cannot start, as the disk is full/u) as string,
    });
  });
  expect(await start(folder)).toHaveLength(22);
});

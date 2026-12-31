import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { hashesOf } from './hashes-of.ts';

test('every file has a line, in an order that is always the same', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flux3-hashes-'));
  onTestFinished(() => rm(root, { recursive: true }));
  await mkdir(join(root, 'b/more'), { recursive: true });
  await mkdir(join(root, 'a'));
  await writeFile(join(root, 'b/more/one.txt'), 'abc');
  await writeFile(join(root, 'a/two.txt'), '');
  await writeFile(join(root, 'not-asked.txt'), '');
  expect(hashesOf(root, ['b', 'a'])).toBe(
    [
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  a/two.txt',
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  b/more/one.txt',
    ].join('\n'),
  );
});

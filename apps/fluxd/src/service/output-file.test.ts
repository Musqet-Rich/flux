import { closeSync, openSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { outputFile } from './output-file.ts';

let folder = '';
beforeEach(async () => {
  folder = await tempFolder();
});

// As the starter opens it.
const opened = (name: string): number => {
  const open = openSync(join(folder, name), 'a', 0o600);
  onTestFinished(() => {
    closeSync(open);
  });
  return open;
};
const sizeOf = (name: string): number => statSync(join(folder, name)).size;

test('it never gets larger than it may, and what was said last is kept', () => {
  const open = opened(outputFile.name);
  const line = `${'x'.repeat(99_999)}\n`;
  const say = (text: string): void => {
    outputFile.makeRoom(() => folder, text.length, open);
    writeSync(open, text);
  };
  for (let i = 0; i < 10; i += 1) say(line);
  expect(sizeOf(outputFile.name)).toBe(outputFile.most);
  say('the last one\n');
  expect(sizeOf(outputFile.name)).toBe(13);
  expect(sizeOf(outputFile.beforeName)).toBe(outputFile.most);
  expect(statSync(join(folder, outputFile.beforeName)).mode % 0o1000).toBe(0o600);
});

test('leaves alone whatever else it prints to, and minds no trouble', () => {
  const other = opened('other');
  writeSync(other, 'x');
  const makeRoom = (folderOf: () => string): void => {
    outputFile.makeRoom(folderOf, outputFile.most, other);
  };
  makeRoom(() => folder);
  writeFileSync(join(folder, outputFile.name), 'y');
  makeRoom(() => folder);
  makeRoom(() => {
    throw new TypeError('no folder');
  });
  expect([sizeOf('other'), sizeOf(outputFile.name)]).toEqual([1, 1]);
});

test('the starter has the same name and size', async () => {
  const starter = await readFile(new URL('starter.sh', import.meta.url), 'utf8');
  expect(starter).toContain(`\nmost_output=${String(outputFile.most)}\n`);
  expect(starter).toContain(`$folder/${outputFile.name}\n`);
  expect(starter).toContain(`$folder/${outputFile.beforeName}"`);
});

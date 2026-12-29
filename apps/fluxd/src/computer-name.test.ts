import { settings } from '@flux/protocol';
import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../test/box-log.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { type AskComputer, computerName } from './computer-name.ts';

const nowhere = '/nowhere/scutil';
const on = (platform: NodeJS.Platform, host: string, scutil = nowhere): AskComputer => ({
  platform,
  host: () => host,
  scutil,
});

const silent = (): string => {
  throw new Error('made up');
};

const program = async (script: string): Promise<string> => {
  const file = join(await tempFolder(), 'scutil');
  await writeFile(file, `#!/bin/sh\n${script}\n`);
  await chmod(file, 0o755);
  return file;
};

test('a Mac says the name in its settings', async () => {
  const scutil = await program('test "$*" = "--get ComputerName" && echo "The desk’s  Mac"');
  expect(await computerName(on('darwin', 'desk.local', scutil))).toBe('The desk’s Mac');
  expect(await computerName(on('linux', 'desk.local', scutil))).toBe('desk');
});

test.each([
  ['is not there', () => nowhere],
  ['has none', () => program('echo')],
  ['fails', () => program('echo "No name"; exit 1')],
])('if what knows that name %s, it is the one in the network', async (_, made) => {
  const scutil = await made();
  expect(await computerName(on('darwin', 'desk.local', scutil))).toBe('desk');
});

test.each([
  ['desk', 'desk'],
  ['desk.example', 'desk.example'],
  ['Desk.Local.', 'Desk'],
  ['a\u202Eb\nc', 'ab c'],
  ['.local', undefined],
  ['\u200B', undefined],
  ['', undefined],
])('in the network it is %j, so %j', async (host, name) => {
  expect(await computerName(on('linux', host))).toBe(name);
});

test('a long one is cut to what the protocol takes, and no character in two', async () => {
  const name = await computerName(on('linux', `${'x'.repeat(299)}😀`));
  expect(name).toBe('x'.repeat(299));
  expect(settings.understands(settings.writeName({ sort: 'name', box: BOX }), name)).toBe(true);
  expect(await computerName(on('linux', 'y'.repeat(400)))).toBe('y'.repeat(300));
});

test('a computer that does not say has none', async () => {
  await expect(computerName({ ...on('linux', ''), host: silent })).resolves.toBeUndefined();
});

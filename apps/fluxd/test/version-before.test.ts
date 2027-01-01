import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { noLaunchctl } from './no-launchctl.ts';
import { tempFolder } from './temp-folder.ts';
import { versionBefore } from './version-before.ts';

const programs = ['fluxd.mjs', 'install.sh', 'starter.sh'];
const textOf = (name: string, launchctl: string): string => `${name} "${launchctl}" and more`;
const licences = { name: 'licences.txt', size: 9, sha256: 'as it was' };
const entryOf = (name: string, text: string): object => ({
  name,
  size: Buffer.byteLength(text),
  sha256: createHash('sha256').update(text).digest('hex'),
});
// Not as a release is made today, in what it says or in how it is written.
const manifestWith = (launchctl: string): string => {
  const files = programs.map((name) => entryOf(name, textOf(name, launchctl)));
  const about = { version: '3.0.0-rc.7', rcFormat: 7, node: '22.1.0', other: 'kept' };
  return JSON.stringify({ files: [licences, ...files], ...about }, null, 1);
};

test('a version that was published is as it was, but that it has no launchctl', async () => {
  const [published, here] = [await tempFolder(), await tempFolder()];
  const put = (name: string, text: string): void => {
    writeFileSync(join(published, name), text);
  };
  put('manifest.json', manifestWith(noLaunchctl.real));
  for (const name of programs) put(name, textOf(name, noLaunchctl.real));
  put('licences.txt', 'as it was');
  vi.stubEnv('FLUXD_BEFORE', published);
  const { version, files } = versionBefore(join(here, 'fluxd.mjs'));
  vi.unstubAllEnvs();
  const read = (name: string): string => readFileSync(join(files, name), 'utf8');
  expect(version).toBe('3.0.0-rc.7');
  for (const name of programs) expect(read(name)).toBe(textOf(name, noLaunchctl.program));
  expect(read('licences.txt')).toBe('as it was');
  expect(read('manifest.json')).toBe(manifestWith(noLaunchctl.program));
});

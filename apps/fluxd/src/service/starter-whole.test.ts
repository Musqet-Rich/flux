import { appendFileSync, chmodSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { type InstalledFluxd, installedFluxd, type Ran } from '../../test/installed-fluxd.ts';

// `fluxd update --back` goes only to a version whose files are as its manifest says.

let fluxd: InstalledFluxd;
beforeEach(async () => {
  fluxd = await installedFluxd();
});

const inFolder = (name: string): string => join(fluxd.program, 'versions/3.0.0-rc.1', name);
const change = (name: string, how: (text: string) => string): void => {
  writeFileSync(inFolder(name), how(fluxd.read(inFolder(name))));
};
const back = (): Promise<Ran> => fluxd.run({}, 'update', '--back');

test.each<[string, string, () => void]>([
  [
    'a program that is not the one it had',
    'fluxd.mjs',
    () => {
      appendFileSync(inFolder('fluxd.mjs'), '//');
    },
  ],
  [
    'another file that was changed',
    'licences.txt',
    () => {
      writeFileSync(inFolder('licences.txt'), '');
    },
  ],
  [
    'a file that cannot be read',
    'licences.txt',
    () => {
      chmodSync(inFolder('licences.txt'), 0o000);
    },
  ],
  [
    'a file that is gone',
    'starter.sh',
    () => {
      rmSync(inFolder('starter.sh'));
    },
  ],
  [
    'no manifest',
    'manifest.json',
    () => {
      rmSync(inFolder('manifest.json'));
    },
  ],
  [
    'a manifest that was not written to its end',
    'manifest.json',
    () => {
      change('manifest.json', (text) => text.slice(0, 200));
    },
  ],
  [
    'the manifest of another version',
    'manifest.json',
    () => {
      change('manifest.json', (text) => text.replace('3.0.0-rc.1', '3.0.0-rc.11'));
    },
  ],
  [
    'a manifest that names a file elsewhere',
    'manifest.json',
    () => {
      change('manifest.json', (text) => text.replace('licences.txt', '../3.0.0-rc.1/licences.txt'));
    },
  ],
  [
    'a manifest without the program',
    'manifest.json',
    () => {
      change('manifest.json', (text) => text.replace('fluxd.mjs', 'fluxd.mj'));
      writeFileSync(inFolder('fluxd.mj'), fluxd.read(inFolder('fluxd.mjs')));
    },
  ],
])('does not go back to %s', async (_, name, spoil) => {
  const before = fluxd.read(join(fluxd.program, 'in-force'));
  spoil();
  const { code, out, error } = await back();
  expect({ code, out }).toEqual({ code: 1, out: '' });
  expect(error).toBe(
    `fluxd: version 3.0.0-rc.1 is not as it was when it was installed (${name}), so nothing was changed. 3.0.0-rc.2 stays in force.\n`,
  );
  expect(fluxd.read(join(fluxd.program, 'in-force'))).toBe(before);
});

test('goes back whatever a later manifest says besides, and however it is written', async () => {
  change('manifest.json', (text) => {
    const { files, ...more } = JSON.parse(text) as { files: Record<string, unknown>[] };
    const turned = files.map(({ name, size, sha256 }) => ({ sha256, size, more: 'a b', name }));
    return JSON.stringify({ ...more, words: { name: 'x' }, files: turned });
  });
  expect(await back()).toMatchObject({ code: 0, error: '' });
});

const withoutTool = (): void => {
  const text = fluxd.read(fluxd.starter);
  const without = text.replaceAll(/command -v (sha256sum|shasum) /gu, 'command -v none-of-these ');
  expect(without).not.toBe(text);
  fluxd.script(fluxd.starter, without);
};

test('goes back without a tool to compare them with, and says so', async () => {
  withoutTool();
  const { code, out } = await back();
  expect(code).toBe(0);
  expect(out).toContain('could not be looked at, as there is neither sha256sum nor shasum here.');
});

test('misses a file also without such a tool', async () => {
  withoutTool();
  rmSync(inFolder('licences.txt'));
  const { code, out, error } = await back();
  expect({ code, out }).toEqual({ code: 1, out: '' });
  expect(error).toContain('(licences.txt), so nothing was changed.');
});

import { execFileSync } from 'node:child_process';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { removeHere } from '../src/remove/remove-here.ts';
import { bundledFluxd } from './bundled-fluxd.ts';
import { sources } from './fluxd-program.ts';
import { bundled } from './install-script.ts';
import { noLaunchctl } from './no-launchctl.ts';
import { releasedFluxd } from './released-fluxd.ts';

// That no fluxd of a test has the real launchctl. What is made is only read here, and nothing of it is started.
// `installed-without-launchctl.test.ts` starts one.

const { real, program, places, systemd, systemdPlace, takenOutOf } = noLaunchctl;
const version = '3.0.0-rc.5';
const pathOf = (file: string): string => join(import.meta.dirname, file);

const nowhere = { source: { list: 'http://127.0.0.1:9', files: 'http://127.0.0.1:9' }, keys: [] };
test.each<[string, () => Promise<string>]>([
  ['bundled fluxd', () => bundled('src/index.ts', version)],
  ['bundled installer', () => bundled('test/install-entry.ts', version)],
  ['installer as it is published', () => bundled('src/install/index.ts', version)],
  ['fluxd that is cut off', () => bundled('test/killed-aside-entry.ts', version)],
  ['built fluxd', async () => readFileSync(await bundledFluxd(), 'utf8')],
  ['fluxd that updates itself', async () => (await releasedFluxd(nowhere))(version)],
])('the %s does not have it', async (_, make) => {
  const text = await make();
  expect(text).not.toContain(real);
  expect(text).not.toContain(systemd);
  expect(text).toContain(program);
});

test('beside the built fluxd there is none that has it', async () => {
  const folder = dirname(await bundledFluxd());
  const having = globSync('*', { cwd: folder }).filter((name) =>
    readFileSync(join(folder, name), 'utf8').includes(real),
  );
  expect(having).toEqual([]);
});

test('nor do the sources, in the process of the tests or in one of their own', () => {
  expect(String(removeHere)).toContain(program);
  expect(String(removeHere)).not.toContain(real);
  const code = `import(${JSON.stringify(pathOf('../src/remove/remove-here.ts'))}).then((it) => console.log(String(it.removeHere)))`;
  // As `fluxd-program.ts` has Node start them, but for the entry.
  const args = [...sources.slice(0, -1), '-e', code];
  const text = execFileSync(process.execPath, args, { encoding: 'utf8' });
  expect(text).toContain(program);
  expect(text).not.toContain(real);
});

const isSource = (name: string): boolean => name.includes('.') && !name.endsWith('.test.ts');
const naming = (what: string): string[] => {
  const cwd = pathOf('../src');
  return globSync('**/*.*', { cwd })
    .filter((name) => isSource(name) && readFileSync(join(cwd, name), 'utf8').includes(what))
    .toSorted();
};

test('a module that names it is known, and a text without it is an error', () => {
  expect(naming(real)).toEqual([...places, 'service/starter.sh'].toSorted());
  expect(naming(systemd)).toEqual(['service/starter.sh', systemdPlace]);
  expect(() => takenOutOf('launchctl')).toThrow('it does not name /bin/launchctl');
});

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { bundledFluxd } from './bundled-fluxd.ts';
import { sources } from './fluxd-program.ts';
import { bundled } from './install-script.ts';
import { version } from './install-world.ts';
import { onlyTemp } from './only-temp.ts';
import { releasedFluxd } from './released-fluxd.ts';

// That each fluxd that a test makes or starts as a program has the guard of `only-temp.ts` in it.

const { isIn, names, sorry } = onlyTemp;
const nowhere = '/flux-no-such-folder';

const nowhereElse = { list: 'http://127.0.0.1:9', files: 'http://127.0.0.1:9' };
test.each<[string, () => Promise<string>]>([
  ['bundled fluxd', () => bundled('src/index.ts', version)],
  ['built fluxd', async () => readFileSync(await bundledFluxd(), 'utf8')],
  [
    'fluxd that updates itself',
    async () => (await releasedFluxd({ source: nowhereElse, keys: [] }))(version),
  ],
])('the %s has all of them', async (_, make) => {
  expect(isIn(await make())).toEqual(names);
});

test('so has one that is started from its sources', () => {
  const file = join(import.meta.dirname, '../src/remove/box-there.ts');
  const code = `import(${JSON.stringify(file)}).then((it) => it.boxThere(${JSON.stringify(nowhere)}))`;
  const args = [...sources.slice(0, -1), '-e', code];
  expect(() => execFileSync(process.execPath, args, { encoding: 'utf8', stdio: 'pipe' })).toThrow(
    sorry,
  );
});

test('without the guard, as where a runner does not know it, no test can begin to remove', () => {
  const file = join(import.meta.dirname, 'to-remove-there.ts');
  const code = `import(${JSON.stringify(file)}).then((it) => it.toRemoveThere({}, () => {}))`;
  expect(() => execFileSync(process.execPath, ['-e', code], { stdio: 'pipe' })).toThrow(
    'this fluxd may delete anywhere',
  );
});

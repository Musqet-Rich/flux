import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build } from 'tsdown';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { checkNames } from './check-names.ts';
import { standAlone } from './stand-alone.ts';
import { writeLicences } from './write-licences.ts';

let folder = '';
beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-build-')));
});
afterEach(async () => {
  await rm(folder, { recursive: true });
});

const has = async (files: Record<string, string>): Promise<void> => {
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      await mkdir(dirname(join(folder, name)), { recursive: true });
      await writeFile(join(folder, name), text);
    }),
  );
};

// The names of the files that it makes of `main.js`, with every package in it that can be found.
const built = async (name = 'program'): Promise<string[]> => {
  await build({
    config: false,
    cwd: folder,
    entry: { [name]: 'main.js' },
    platform: 'node',
    logLevel: 'silent',
    deps: { alwaysBundle: [/^in-/u], onlyBundle: false },
    plugins: [standAlone(), writeLicences(), checkNames()],
  });
  return (await readdir(join(folder, 'dist'))).toSorted();
};

const pack = (name: string, more: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries({
      'package.json': JSON.stringify({ name, version: '1.2.3', main: 'index.js' }),
      ...more,
    }).map(([file, text]) => [`node_modules/${name}/${file}`, text]),
  );

test('what needs only Node is one file', async () => {
  await has({ 'main.js': "import { sep } from 'node:path';\nconsole.log(sep);\n" });
  expect(await built()).toEqual(['program.mjs']);
});

test('the licence of each package that went in is put beside it', async () => {
  await has({
    'main.js': "import one from 'in-one';\nimport two from '@in/two';\nconsole.log(one, two);\n",
    ...pack('in-one', { 'index.js': 'module.exports = 1;\n', LICENSE: 'Terms of one\n' }),
  });
  await expect(built()).rejects.toThrow('It would not run alone, as it needs @in/two.');
  await has({ 'main.js': "import one from 'in-one';\nconsole.log(one);\n" });
  expect(await built()).toEqual(['licences.txt', 'program.mjs']);
  expect(await readFile(join(folder, 'dist/licences.txt'), 'utf8')).toBe(
    'These packages are part of this program.\n\nin-one 1.2.3\n\nTerms of one\n',
  );
});

test('a package without a licence does not go in', async () => {
  await has({
    'main.js': "import one from 'in-one';\nconsole.log(one);\n",
    ...pack('in-one', { 'index.js': 'module.exports = 1;\n' }),
  });
  await expect(built()).rejects.toThrow('in-one has no licence that could go with it.');
});

test('what a package only tries to load is found too', async () => {
  const tries = "try { module.exports = require('faster'); } catch { module.exports = 1; }\n";
  await has({
    'main.js': "import one from 'in-one';\nconsole.log(one);\n",
    ...pack('in-one', { 'index.js': tries, LICENSE: 'Terms of one\n' }),
  });
  await expect(built()).rejects.toThrow('It would not run alone, as it needs faster.');
});

test.each(["require(process.env.X || 'faster')", "require.resolve('faster')"])(
  'a name that is only worked out while it runs is refused: %s',
  async (asks) => {
    await has({
      'main.js': "import one from 'in-one';\nconsole.log(one);\n",
      ...pack('in-one', { 'index.js': `module.exports = ${asks};\n`, LICENSE: 'Terms of one\n' }),
    });
    await expect(built()).rejects.toThrow('It works out the name of a module only while it runs.');
  },
);

test('what is loaded only later is found too', async () => {
  await has({ 'main.js': "console.log(await import('later'));\n" });
  await expect(built()).rejects.toThrow('It would not run alone, as it needs later.');
});

test('a file that is called like one of V2 is not written', async () => {
  await has({ 'main.js': 'console.log(1);\n' });
  await expect(built('index')).rejects.toThrow('index.mjs has the name of a file of V2.');
  await expect(readdir(join(folder, 'dist'))).rejects.toThrow('ENOENT');
});

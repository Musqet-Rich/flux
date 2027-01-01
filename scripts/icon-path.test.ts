import { fileURLToPath } from 'node:url';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { expect, test } from 'vitest';

import { iconPath } from './icon-path.ts';
import { writeLicences } from './write-licences.ts';

const app = fileURLToPath(new URL('../apps/app/', import.meta.url));
const byPath = '../node_modules/@phosphor-icons/core';

// A build of one file of the app with this text, that is never on the disk.
const built = async (
  text: string,
  file = 'made-up.ts',
): Promise<Rolldown.RolldownOutput['output']> => {
  const entry = `${app}src/${file}`;
  const madeUp = {
    name: 'made-up',
    resolveId: (id: string) => (id === entry ? id : null),
    load: (id: string) => (id === entry ? text : null),
  };
  const result = await build({
    root: app,
    configFile: false,
    publicDir: false,
    logLevel: 'silent',
    plugins: [madeUp, iconPath(), writeLicences()],
    build: { write: false, minify: false, rolldownOptions: { input: entry } },
  });
  return (result as Rolldown.RolldownOutput).output;
};
const taking = (id: string): string => `import it from '${id}'; console.log(it);`;

test('an icon is the text of its path, and its licence goes with it', async () => {
  const [code, ...rest] = await built(taking('@phosphor-icons/core/regular/plus.svg?path'));
  expect(code.code).toMatch(/"M224,128[\dA-Za-z,.-]+"/u);
  expect(code.code).not.toContain('svg');
  expect(code.code.length).toBeLessThan(1000);
  expect(rest).toMatchObject([
    {
      fileName: 'licences.txt',
      source: expect.stringMatching(/@phosphor-icons\/core 2[^]+MIT License/u) as string,
    },
  ]);
});

test('a filled one is taken too', async () => {
  const [code] = await built(taking('@phosphor-icons/core/fill/stop-fill.svg?path'));
  expect(code.code).toMatch(/"M[\dA-Za-z,.-]+"/u);
});

test.each([
  ['the index', taking('@phosphor-icons/core')],
  ['the index, later', `void import('@phosphor-icons/core');`],
  ['the index, handed on', `export * from '@phosphor-icons/core';`],
  ['the file of the index', taking('@phosphor-icons/core/dist/index.mjs')],
  ['the React package', taking('@phosphor-icons/react')],
  ['one icon of the React package', taking('@phosphor-icons/react/dist/ssr/Plus')],
  ['another weight', taking('@phosphor-icons/core/bold/plus-bold.svg?path')],
  ['an icon as a file', taking('@phosphor-icons/core/regular/plus.svg')],
  ['the index by its path', taking(`${byPath}/dist/index.mjs`)],
  ['the index by its path, later', `void import('${byPath}/dist/index.mjs');`],
  ['another weight by its path', taking(`${byPath}/assets/bold/plus-bold.svg?path`)],
  ['the text of an icon by its path', taking(`${byPath}/assets/regular/plus.svg?raw`)],
  ['icons by a pattern', `console.log(import.meta.glob('${byPath}/assets/regular/plus*.svg'));`],
  [
    'the address of an icon',
    `console.log(new URL('${byPath}/assets/regular/plus.svg', import.meta.url).href);`,
  ],
])('%s stops the build', async (_, text) => {
  await expect(built(text)).rejects.toThrow(/is not for the app/u);
});

test.each([
  ['by its name', `url('@phosphor-icons/core/regular/plus.svg')`],
  ['by its path', `url(${byPath}/assets/regular/plus.svg)`],
  ['without url', `image-set('${byPath}/assets/regular/plus.svg' 1x)`],
])('an icon in CSS, %s, stops the build', async (_, image) => {
  await expect(built(`.made-up { background: ${image}; }`, 'made-up.css')).rejects.toThrow(
    /is not for the app/u,
  );
});

test.each([
  ['that is not there', 'regular/no-such-icon', /no-such-icon/u],
  ['of more than one path', 'fill/stack-fill', /is not one path/u],
])('an icon %s stops the build', async (_, icon, why) => {
  await expect(built(taking(`@phosphor-icons/core/${icon}.svg?path`))).rejects.toThrow(why);
});

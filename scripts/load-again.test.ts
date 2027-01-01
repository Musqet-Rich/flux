import { fileURLToPath } from 'node:url';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { expect, test } from 'vitest';

import { loadAgain } from './load-again.ts';

const app = fileURLToPath(new URL('../apps/app/', import.meta.url));

// A build of one file with this text, that is never on the disk.
const built = async (text: string): Promise<Rolldown.RolldownOutput['output']> => {
  const entry = `${app}src/made-up.ts`;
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
    plugins: [madeUp, loadAgain()],
    build: { write: false, minify: false, rolldownOptions: { input: entry } },
  });
  return (result as Rolldown.RolldownOutput).output;
};

test('the file is one of its own, and is asked for with what is put behind its address', async () => {
  const output = await built(`import load from 'again:./maths/em-of.ts'; void load('?again=1');`);
  const files = output.filter((one) => one.type === 'chunk');
  expect(files).toHaveLength(2);
  const later = files.find(({ name }) => name === 'em-of');
  expect(later?.exports).toEqual(['emOf']);
  const first = files.find(({ name }) => name !== 'em-of');
  expect(first?.code).toContain(later?.fileName);
  expect(first?.code).toMatch(/import\([^)]*\baddress\w* \+ again\s*\)/u);
});

test('a file that is not there stops the build', async () => {
  await expect(built(`import load from 'again:./no-such.ts'; void load('');`)).rejects.toThrow(
    /There is no file for/u,
  );
});

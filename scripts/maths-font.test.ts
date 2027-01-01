import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { expect, test } from 'vitest';

import { writeLicences } from './write-licences.ts';

// The one file of a font that the app ships (ADR 0073).

const app = fileURLToPath(new URL('../apps/app/', import.meta.url));
const font = `${app}node_modules/@fontsource/noto-sans-math/files/noto-sans-math-math-400-normal.woff2`;

test('the font is the one that is in the ledger', () => {
  const sum = createHash('sha256').update(readFileSync(font)).digest('hex');
  const ledger = readFileSync(new URL('../docs/adr/0010-dependencies.md', import.meta.url), 'utf8');
  const row = ledger.split('\n').find((line) => line.startsWith('| `@fontsource/noto-sans-math`'));
  expect(row).toContain(sum);
});

test('it comes as one file of the app, and its licence goes with it', async () => {
  const result = await build({
    root: app,
    configFile: false,
    publicDir: false,
    logLevel: 'silent',
    plugins: [writeLicences('licences.txt', app)],
    build: { write: false, rolldownOptions: { input: `${app}src/styles/maths.css` } },
  });
  const { output } = result as Rolldown.RolldownOutput;
  const files = new Map(output.map((one) => [one.fileName, one]));
  const fonts = [...files.keys()].filter((name) => /\.(?:woff2?|ttf|otf)$/u.test(name));
  expect(fonts).toEqual([expect.stringMatching(/^assets\/noto-sans-math-.*\.woff2$/u)]);
  expect(files.get('licences.txt')).toMatchObject({
    source: expect.stringMatching(
      /@fontsource\/noto-sans-math 6\.0\.0\n[^]+SIL OPEN FONT LICENSE Version 1\.1/u,
    ) as string,
  });
});

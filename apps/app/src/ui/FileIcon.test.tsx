import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { fileDrawings } from './file-drawings.ts';
import { FileIcon } from './FileIcon.tsx';

const all = Object.entries(fileDrawings);

test.each(all)('%s is one drawing of its own', (_, path) => {
  expect(path).toMatch(/^M[\dA-Za-z,.-]+$/u);
  expect(all.filter(([, other]) => other === path)).toHaveLength(1);
});

test.each([
  ['a.ts', undefined, 'ts'],
  ['a.ts', 'file', 'ts'],
  // A folder can be called anything.
  ['a.ts', 'folder', 'folder'],
  ['a.ts', 'open', 'open'],
  ['a.ts', 'repo', 'folder'],
  // Of these the name does not say what they are.
  ['a.ts', 'link', 'plain'],
  ['a.ts', 'other', 'plain'],
] as const)('%s as %s has the drawing for %s', (name, type, kind) => {
  // Nothing for a screen reader.
  expect(renderToStaticMarkup(<FileIcon {...{ name, type }} />)).toBe(
    `<svg class="icon icon-file" viewBox="0 0 256 256" aria-hidden="true"><path d="${fileDrawings[kind]}"></path></svg>`,
  );
});

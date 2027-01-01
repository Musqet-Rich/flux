import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { drawings } from './drawings.ts';
import type { IconName } from './Icon.tsx';
import { Icon } from './Icon.tsx';

const names = Object.keys(drawings) as IconName[];

test.each(names)('%s is one drawing of its own, and says nothing to a screen reader', (name) => {
  expect(drawings[name]).toMatch(/^M[\dA-Za-z,.-]+$/u);
  expect(names.filter((other) => drawings[other] === drawings[name])).toEqual([name]);
  expect(renderToStaticMarkup(<Icon name={name} />)).toBe(
    `<svg class="icon icon-${name}" viewBox="0 0 256 256" aria-hidden="true"><path d="${drawings[name]}"></path></svg>`,
  );
});

import { expect, test } from 'vitest';

import { BuildError } from './build-error.ts';
import { refuseV2Names } from './refuse-v2-names.ts';

test.each([
  'index.mjs',
  'flux-mcp.mjs',
  'flux-pi-extension.mjs',
  'assets/index.mjs',
  'assets\\index.mjs',
  'Index.mjs',
])('%s is refused', (file) => {
  expect(() => {
    refuseV2Names(['fluxd.mjs', file]);
  }).toThrow(BuildError);
});

test('names of our own pass, also those that hold one of V2', () => {
  expect(() => {
    refuseV2Names(['fluxd.mjs', 'relay.mjs', 'index.html', 'assets/index-abc.js', 'my-index.mjs']);
  }).not.toThrow();
});

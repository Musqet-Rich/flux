import { expect, test } from 'vitest';

import { appName } from './app-name.ts';

test.each([
  ['3.0.0-rc.1', 'Flux RC'],
  ['3.1.0-rc.12', 'Flux RC'],
  ['3.0.0', 'Flux'],
  ['3.0.0-dev', 'Flux'],
])('%s calls itself %s', (version, name) => {
  expect(appName(version)).toBe(name);
});

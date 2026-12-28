import { join } from 'node:path';
import { expect, test } from 'vitest';

import { appFolder } from './app-folder.ts';

test.each([undefined, '', ' '])('is the app beside the relay when the variable is %j', (set) => {
  expect(appFolder({ FLUX3_APP_DIR: set })).toBe(join(import.meta.dirname, '../../app/dist'));
});

test('is what the variable says', () => {
  expect(appFolder({ FLUX3_APP_DIR: '/srv/flux app' })).toBe('/srv/flux app');
});

import { readFileSync } from 'node:fs';
import { expect } from 'vitest';

import { writes } from './writes.ts';

// Before each test file of fluxd (vitest.config.ts). A comment in the file says whether it needs the
// writes of fluxd as they are (engineering.md § Testing).
const { testPath } = expect.getState();
if (testPath === undefined) throw new TypeError('the test file has no name');
if (!writes.isFull(readFileSync(testPath, 'utf8'))) writes.quick();

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

// Only for what is run by hand here. Nothing of it is in the suite, which takes `*.test.ts`.
export default defineConfig({
  // Not in here, where git would have to be told of it.
  cacheDir: join(tmpdir(), 'fluxd-cost'),
  test: {
    root: import.meta.dirname,
    include: ['cost-over-time.ts'],
    testTimeout: 60 * 60_000,
    disableConsoleIntercept: true,
  },
});

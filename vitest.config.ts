import { defineConfig } from 'vitest/config';

import { noLaunchctl } from './apps/fluxd/test/no-launchctl.ts';
import { onlyTemp } from './apps/fluxd/test/only-temp.ts';
import { iconPath } from './scripts/icon-path.ts';
import { loadAgain } from './scripts/load-again.ts';

// One Vitest run for the whole workspace, one project per package, each named after its
// package.json so `vitest --project @flux/<name>` works uniformly. Projects are defined inline
// rather than by glob because a glob-found project does not inherit the root `test` options.

// Tests are `thing.test.ts` next to `thing.ts` (engineering.md § Testing), so `.spec.ts` and
// files under `__tests__/` are not collected and cannot pass by accident. A `.only` left in a
// test file fails the run everywhere, not only under CI=1 (Vitest's default).

export default defineConfig({
  // No test reaches the real launchd or a real data folder (engineering.md § Testing).
  plugins: [noLaunchctl.plugin, onlyTemp.plugin],
  test: {
    include: ['{src,test}/**/*.test.{ts,tsx}'],
    allowOnly: false,
    projects: [
      { extends: true, test: { name: '@flux/protocol', root: 'packages/protocol' } },
      { extends: true, test: { name: '@flux/pretend-fluxd', root: 'packages/pretend-fluxd' } },
      {
        extends: true,
        // The tests' own way to write without waiting for the drive (engineering.md § Testing).
        test: { name: '@flux/fluxd', root: 'apps/fluxd', setupFiles: ['test/set-up.ts'] },
      },
      { extends: true, test: { name: '@flux/relay', root: 'apps/relay' } },
      { extends: true, test: { name: 'scripts', root: 'scripts', include: ['**/*.test.ts'] } },
      {
        extends: true,
        // As the build of the app has it.
        plugins: [iconPath(), loadAgain()],
        // Vitest empties every stylesheet, also one that a test reads as text.
        test: {
          name: '@flux/app',
          root: 'apps/app',
          css: { include: /\.css\?raw$/u },
          // Node cannot load the entry of it that the app ships: its files name each other without `.js`.
          server: { deps: { inline: ['temml'] } },
        },
      },
    ],
    // Coverage is measured and enforced for packages/protocol only (engineering.md § Testing).
    coverage: {
      provider: 'v8',
      include: ['packages/protocol/src/**/*.ts'],
      // Vitest matches the test `include` relative to the root, so it does not catch
      // packages/protocol/src/*.test.ts by itself. The gate is on the source.
      exclude: ['packages/protocol/src/**/*.test.ts'],
      // Vitest hides fully covered files from the text table when it detects an AI agent. Always
      // list every measured file, so a reader can see what the 100% gate covers.
      reporter: [['text', { skipFull: false }], 'lcov'],
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
});

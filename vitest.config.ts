import { defineConfig } from 'vitest/config';

// One Vitest run for the whole workspace, one project per package, each named after its
// package.json so `vitest --project @flux/<name>` works uniformly. Projects are defined inline
// rather than by glob because a glob-found project does not inherit the root `test` options.

// Tests are `thing.test.ts` next to `thing.ts` (engineering.md § Testing), so `.spec.ts` and
// files under `__tests__/` are not collected and cannot pass by accident. A `.only` left in a
// test file fails the run everywhere, not only under CI=1 (Vitest's default).
const project = (name: string, root: string): { extends: true; test: object } => ({
  extends: true,
  test: { name, root },
});

export default defineConfig({
  test: {
    include: ['{src,test}/**/*.test.{ts,tsx}'],
    allowOnly: false,
    projects: [
      project('@flux/protocol', 'packages/protocol'),
      project('@flux/fluxd', 'apps/fluxd'),
      project('@flux/relay', 'apps/relay'),
      project('@flux/app', 'apps/app'),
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

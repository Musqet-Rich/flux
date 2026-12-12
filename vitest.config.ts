import { configDefaults, defineConfig } from 'vitest/config';

// One Vitest run for the whole workspace, one project per package, each named after its
// package.json so `vitest --project @flux/<name>` works uniformly. Projects are defined inline
// rather than by glob because a glob-found project does not inherit the root `test` options:
// `extends: true` makes each one pick up `include` and `allowOnly` below, and the pwa extends
// its own vite.config.ts (it needs the Vue plugin) with the same options restated.
//
// PWA component, editor, markdown and appearance tests (@vue/test-utils `mount`, engineering.md § Testing) need a DOM,
// so they run in a second pwa project under happy-dom (ADR 0010 ledger); everything else in the
// pwa (client, store, router) is plain TypeScript and runs in Node like the other packages.

// Tests are `thing.test.ts` next to `thing.ts` (engineering.md § Testing), so `.spec.ts` and
// files under `__tests__/` are not collected and cannot pass by accident. A `.only` left in a
// test file fails the run everywhere, not only under CI=1 (Vitest's default).
const testRules = {
  include: ['{src,test}/**/*.test.ts'],
  allowOnly: false,
};
const pwaDom = [
  'src/components/**/*.test.ts',
  'src/editor/**/*.test.ts',
  'src/markdown/render-markdown.test.ts',
  // Need a DOM: listen on `document`, measure an element's computed style, or set the root's
  // attributes.
  'src/appearance/apply-appearance.test.ts',
  'src/composables/useAutoGrow.test.ts',
  'src/composables/useBackCloses.test.ts',
  'src/composables/useCommandHistory.test.ts',
  'src/composables/useDismiss.test.ts',
  'src/composables/useEscape.test.ts',
  'src/composables/useFileDrop.test.ts',
  'src/composables/useFocusChord.test.ts',
  'src/composables/usePhone.test.ts',
  'src/composables/usePresence.test.ts',
  'src/composables/useShownSession.test.ts',
  'src/composables/useToday.test.ts',
  'src/composables/useWide.test.ts',
  'src/store/wake-on-return.test.ts',
];

export default defineConfig({
  test: {
    ...testRules,
    projects: [
      { extends: true, test: { name: '@flux/protocol', root: 'packages/protocol' } },
      // Daemon tests run the real thing: git repos, a whole daemon, agent processes that each
      // cost a Node start. That work alone came within a second of Vitest's 5s default at load
      // 45 and went past it with parallel full checks running (#223). Nothing in them waits on
      // a clock, so the budget is sized to the work; a hang still fails.
      {
        extends: true,
        test: {
          name: '@flux/daemon',
          root: 'apps/daemon',
          testTimeout: 20_000,
          hookTimeout: 20_000,
        },
      },
      { extends: true, test: { name: '@flux/relay', root: 'apps/relay' } },
      {
        extends: './apps/pwa/vite.config.ts',
        test: {
          name: '@flux/pwa',
          root: 'apps/pwa',
          ...testRules,
          exclude: [...configDefaults.exclude, ...pwaDom],
        },
      },
      {
        extends: './apps/pwa/vite.config.ts',
        test: {
          name: '@flux/pwa-dom',
          root: 'apps/pwa',
          ...testRules,
          include: pwaDom,
          environment: 'happy-dom',
        },
      },
    ],
    // Coverage is measured and enforced for packages/protocol only
    // (docs/engineering.md § Testing: 100%, enforced).
    coverage: {
      provider: 'v8',
      include: ['packages/protocol/src/**/*.ts'],
      // Both Vitest 4 and 5 drop files matching the test `include` from coverage, but Vitest 5
      // matches it relative to the root, so `{src,test}/**/*.test.ts` no longer catches
      // packages/protocol/src/*.test.ts. The gate is on the source; this keeps the measured set
      // to the protocol source files, as before.
      exclude: ['packages/protocol/src/**/*.test.ts'],
      // Vitest hides fully covered files from the text table when it detects an AI agent
      // (skipFull defaults to true there). Always list every measured file so a reader can see
      // what the 100% gate actually covers.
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

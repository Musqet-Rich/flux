import { defineConfig } from 'tsdown';

// One entry, one ESM file. `@flux/protocol` is bundled in; hono and @hono/node-server stay
// external and are installed next to dist by `pnpm install`.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  platform: 'node',
  deps: { alwaysBundle: ['@flux/protocol'] },
});

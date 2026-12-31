import { defineConfig } from 'tsdown';

import { checkNames } from '../../scripts/check-names.ts';
import { stampBuild } from '../../scripts/stamp-build.ts';

// One entry, one ESM file. `@flux/protocol` is bundled in; ws, hono and @hono/node-server stay
// external and are installed next to dist by `pnpm install`.
export default defineConfig({
  entry: { relay: 'src/index.ts' },
  platform: 'node',
  deps: { alwaysBundle: ['@flux/protocol'] },
  define: stampBuild(process.env),
  plugins: [checkNames()],
});

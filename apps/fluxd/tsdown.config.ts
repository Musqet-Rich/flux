import { defineConfig } from 'tsdown';

// One entry, one ESM file. `@flux/protocol` is bundled in, so the built fluxd needs nothing from
// the workspace.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  platform: 'node',
  deps: { alwaysBundle: ['@flux/protocol'] },
});

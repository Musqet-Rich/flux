import { defineConfig } from 'tsdown';

import { checkNames } from '../../scripts/check-names.ts';
import { stampBuild } from '../../scripts/stamp-build.ts';
import { standAlone } from '../../scripts/stand-alone.ts';
import { writeLicences } from '../../scripts/write-licences.ts';

// One entry, one ESM file, which needs nothing but Node: all that it imports is bundled in.
export default defineConfig({
  entry: { fluxd: 'src/index.ts' },
  platform: 'node',
  deps: { alwaysBundle: ['@flux/protocol', 'ws'], onlyBundle: ['ws'] },
  define: {
    ...stampBuild(process.env),
    // `ws` would look for these two packages wherever fluxd lies, and run what it finds there. It
    // has the same in itself.
    'process.env.WS_NO_BUFFER_UTIL': '"1"',
    'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
  },
  plugins: [standAlone(), writeLicences(), checkNames()],
});

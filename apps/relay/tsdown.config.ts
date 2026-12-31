import { defineConfig } from 'tsdown';

import { checkNames } from '../../scripts/check-names.ts';
import { stampBuild } from '../../scripts/stamp-build.ts';
import { standAlone } from '../../scripts/stand-alone.ts';
import { writeLicences } from '../../scripts/write-licences.ts';

// One entry, one ESM file, which needs nothing but Node: all that it imports is bundled in.
export default defineConfig({
  entry: { relay: 'src/index.ts' },
  platform: 'node',
  deps: {
    // Also what they are asked for by the name of a part, such as `hono/ws`.
    alwaysBundle: ['@flux/protocol', /^@hono\/node-server(?:\/|$)/u, /^hono(?:\/|$)/u, 'ws'],
    onlyBundle: ['@hono/node-server', 'hono', 'ws'],
  },
  define: {
    ...stampBuild(process.env),
    // As in the build of fluxd: `ws` would look for two packages wherever the relay lies.
    'process.env.WS_NO_BUFFER_UTIL': '"1"',
    'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
  },
  plugins: [standAlone(), writeLicences(), checkNames()],
});

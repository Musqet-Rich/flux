import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Rolldown } from 'tsdown';

import { checkNames } from '../../scripts/check-names.ts';
import { buildOf } from '../../scripts/build-of.ts';
import { stampBuild } from '../../scripts/stamp-build.ts';
import { standAlone } from '../../scripts/stand-alone.ts';
import { writeInstallScript } from '../../scripts/write-install-script.ts';
import { writeLicences } from '../../scripts/write-licences.ts';

// The script that starts an installed fluxd is a file of the release like the others, as it is.
const starter = {
  name: 'starter',
  buildStart(this: Rolldown.PluginContext) {
    this.emitFile({
      type: 'asset',
      fileName: 'starter.sh',
      source: readFileSync(join(import.meta.dirname, 'src/service/starter.sh'), 'utf8'),
    });
  },
};

const stamp = stampBuild(process.env);

// Two builds, each of one entry and one ESM file that needs nothing but Node: all that it imports is
// bundled in.
export default defineConfig([
  {
    entry: { fluxd: 'src/index.ts' },
    platform: 'node',
    deps: { alwaysBundle: ['@flux/protocol', 'ws'], onlyBundle: ['ws'] },
    define: {
      ...stamp,
      // `ws` would look for these two packages wherever fluxd lies, and run what it finds there. It
      // has the same in itself.
      'process.env.WS_NO_BUFFER_UTIL': '"1"',
      'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
    },
    plugins: [starter, standAlone(), writeLicences(), checkNames()],
  },
  // The installer goes into `install.sh`, together with the starter.
  {
    entry: { install: 'src/install/index.ts' },
    platform: 'node',
    deps: { alwaysBundle: ['@flux/protocol'], onlyBundle: [] },
    define: stamp,
    plugins: [standAlone(), writeInstallScript(buildOf(process.env).version), checkNames()],
  },
]);

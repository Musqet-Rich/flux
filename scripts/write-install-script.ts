import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Rolldown } from 'tsdown';

import { BuildError } from './build-error.ts';
import { installScript } from './install-script.ts';
import { lowestNode } from './lowest-node.ts';

const root = join(import.meta.dirname, '..');

// Makes `install.sh` for this version out of the one file that this build bundles, and leaves that out.
export const writeInstallScript = (version: string): Rolldown.Plugin => ({
  name: 'write-install-script',
  generateBundle(_options, bundle) {
    const [chunk, ...more] = Object.values(bundle);
    if (chunk?.type !== 'chunk' || more.length > 0) {
      throw new BuildError('The installer has to be one file.');
    }
    // The licence of a package would have to go with it.
    if (chunk.moduleIds.some((id) => id.includes('node_modules'))) {
      throw new BuildError('The installer may have no package in it.');
    }
    const source = installScript({
      version,
      node: lowestNode(root),
      starter: readFileSync(join(root, 'apps/fluxd/src/service/starter.sh'), 'utf8'),
      installer: chunk.code,
    });
    delete bundle[chunk.fileName];
    this.emitFile({ type: 'asset', fileName: 'install.sh', source });
  },
});

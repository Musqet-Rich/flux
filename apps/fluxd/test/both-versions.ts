import { join } from 'node:path';

import { bundledFluxd } from './bundled-fluxd.ts';
import { versionBefore } from './version-before.ts';

// The files of two fluxd: of this version, and of the one before it as `versionBefore` has it. For
// the `beforeAll` of a test file.
export const bothVersions = async (): Promise<Record<'new' | 'before', string>> => {
  const bundle = await bundledFluxd();
  return { new: bundle, before: join(versionBefore(bundle).files, 'fluxd.mjs') };
};

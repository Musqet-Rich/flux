import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from './build-error.ts';

// `>=24.11` in the package.json of this folder as a release says it: the lowest version, in full.
export const lowestNode = (folder: string): string => {
  const found = /"node": ">=(\d+\.\d+)"/u.exec(readFileSync(join(folder, 'package.json'), 'utf8'));
  if (found === null) throw new BuildError('package.json does not say the lowest Node as >=24.11.');
  return `${found[1]}.0`;
};

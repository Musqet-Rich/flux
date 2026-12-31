import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ToPlaceProgram } from './to-place.ts';

export const starterOf = ({ loaded }: ToPlaceProgram): Buffer =>
  readFileSync(join(loaded, 'starter.sh'));

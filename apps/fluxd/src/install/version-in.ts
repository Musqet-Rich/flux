import { join } from 'node:path';

import type { ToPlaceProgram } from './to-place.ts';

export const versionIn = ({ places, release }: ToPlaceProgram): string =>
  join(places.versions, release.manifest.version);

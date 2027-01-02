import { readFileSync } from 'node:fs';

import { isSameFile } from '../service/is-same-file.ts';
import { unitFile } from '../service/unit-file.ts';

// On Linux the starter does not know the service. So that one goes on with the version that it has.
export const aboutService = (starter: string | undefined, home: string): string => {
  try {
    const its = unitFile.read(readFileSync(unitFile.pathIn(home), 'utf8'));
    if (starter === undefined || its === undefined || !isSameFile(its.starter, starter)) return '';
  } catch {
    return '';
  }
  return 'fluxd is a service here, which still runs the other version. To start it with this one, which cuts off the turns that run: fluxd service install\n';
};

import { readFileSync } from 'node:fs';

import { isSameFile } from '../service/is-same-file.ts';
import { unitFile } from '../service/unit-file.ts';

// The starters of the first candidates, which no update replaces, do not know the service on Linux. So that one
// goes on with the version that it has. A later one has the service start anew by itself, and has this name in it.
const knowsSystemd = 'has_systemd';

export const aboutService = (starter: string | undefined, home: string): string => {
  try {
    const its = unitFile.read(readFileSync(unitFile.pathIn(home), 'utf8'));
    if (starter === undefined || its === undefined || !isSameFile(its.starter, starter)) return '';
    if (readFileSync(starter, 'utf8').includes(knowsSystemd)) return '';
  } catch {
    return '';
  }
  return 'fluxd is a service here, which still runs the other version. To start it with this one, which cuts off the turns that run: fluxd service install\n';
};

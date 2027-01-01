import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { thrownAwayMac } from '../beside/thrown-away-mac.ts';
import { file, service, until } from '../service-here.ts';

const launchctl = (...args: readonly string[]): number | null => {
  thrownAwayMac();
  return spawnSync('/bin/launchctl', args).status;
};

// Takes all of it off this Mac after the test, however that ended. Called ahead of whatever else is to be
// cleared up: what is done after a test goes from the first to the last, and the service has to have ended
// before its folders go.
export const clearMac = (t: TestContext): void => {
  thrownAwayMac();
  t.after(async () => {
    launchctl('unsetenv', 'NODE_EXTRA_CA_CERTS');
    launchctl('bootout', service);
    rmSync(file, { force: true });
    // If one of these throws, Node leaves out the rest and never ends.
    await until('launchd forgets the service', () =>
      launchctl('print', service) === 0 ? null : true,
    ).catch((error: unknown) => {
      console.log(String(error));
    });
    rmSync(join(homedir(), '.local/share/fluxd'), { recursive: true, force: true });
    rmSync(join(homedir(), '.local/bin/fluxd'), { force: true });
  });
};

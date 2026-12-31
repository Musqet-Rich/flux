import { join } from 'node:path';
import { expect, test } from 'vitest';

import { atTerminal } from '../../test/at-terminal.ts';
import { keptAlive } from '../../test/kept-alive.ts';
import { releasedFluxd } from '../../test/released-fluxd.ts';
import { filesIn, tempFolder } from '../../test/temp-folder.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';

// All of it but launchd: the starter, the one file of a release, and a stand-in for GitHub.

const [old, next] = ['3.0.0-rc.2', '3.0.0-rc.3'] as const;
const patient = { timeout: 15_000 };

test(
  'the service goes on to the next version by itself, and stays up',
  { timeout: 60_000 },
  async () => {
    const fluxd = await updatableFluxd();
    const { installed, github, versions } = fluxd;
    const program = await releasedFluxd(github);
    installed.script(join(versions, old, 'fluxd.mjs'), program(old));
    fluxd.publish(next, { program: program(next) });
    const folder = join(await tempFolder(), 'data');
    const service = keptAlive(installed.starter, ['service', 'run'], {
      HOME: installed.home,
      PATH: join(installed.home, 'bin'),
      FLUXD_DATA: folder,
      FLUXD_RELAY: 'http://127.0.0.1:9',
    });
    const starts = (): number => service.out().split('data folder').length - 1;
    await expect.poll(starts, patient).toBe(1);
    const at = atTerminal(folder, 'update');
    expect([await at.code, at.complaints]).toEqual([0, []]);
    expect(at.screen()).toContain(`${next} is in force. fluxd ends now`);
    await expect.poll(starts, patient).toBe(2);
    expect(fluxd.inForce()).toContain(`current ${next} 24.11.0\nbefore ${old} 24.11.0\n`);
    // Once all is taken up, a second one finds nothing newer than the one that runs.
    await expect.poll(() => filesIn(folder), patient).not.toContain('updating');
    const again = atTerminal(folder, 'update');
    expect(await again.code).toBe(0);
    expect(again.screen()).toContain('There is no newer version.');
    expect(service.ends).toEqual([0]);
  },
);

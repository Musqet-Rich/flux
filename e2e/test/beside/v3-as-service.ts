import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { delimiter, dirname } from 'node:path';
import type { TestContext } from 'node:test';

import type { World } from '../begin.ts';
import { installFluxd } from '../install-fluxd.ts';
import type { MadeUpBox } from '../made-up-box.ts';
import { runningService } from '../running-service.ts';
import { appOfV3 } from './app-of-v3.ts';
import type { SessionsOfV3 } from './sessions-of-v3.ts';
import { sessionsOfV3 } from './sessions-of-v3.ts';

export interface V3Service extends Pick<World, 'box' | 'page' | 'address' | 'fluxd'>, SessionsOfV3 {
  // Kills fluxd, and waits until launchd has started another one that answers.
  readonly crash: () => Promise<void>;
  // Goes back to the version before.
  readonly goBack: () => Promise<void>;
  readonly removeAndInstall: () => Promise<void>;
}

// V3 as its own command installs it, with a relay on this machine and an app in a browser.
export const v3AsService = async (t: TestContext, box: MadeUpBox): Promise<V3Service> => {
  const { FLUXD_RELAY: _, ...given } = box.env;
  // launchd gives it the home of the user. What it is started with needs a Node on the PATH.
  const path = [given['PATH'] ?? '', dirname(process.execPath)].join(delimiter);
  const env: Record<string, string> = { ...given, HOME: homedir(), PATH: path };
  const installed = await installFluxd(t, { folder: box.folder, env });
  const does = (...args: readonly string[]): void => {
    const { status, said } = installed.fluxd(...args);
    assert.equal(status, 0, said);
  };
  does('service', 'install');
  let pid = await runningService.pidOf(installed);
  const { page, address } = await appOfV3(t, env);

  // Until another one answers, and the app has heard of it.
  const anew = async (act: () => void): Promise<void> => {
    const before = pid;
    act();
    pid = await runningService.pidOf(installed, before);
    await page.reload();
    await page.hides('Disconnected.');
  };
  return {
    box,
    page,
    address,
    fluxd: () => pid,
    ...sessionsOfV3(page),
    crash: () =>
      anew(() => {
        process.kill(pid, 'SIGKILL');
      }),
    goBack: () =>
      anew(() => {
        does('update', '--back');
      }),
    removeAndInstall: () =>
      anew(() => {
        does('service', 'remove');
        assert.equal(installed.fluxd('service', 'status').status, 1);
        does('service', 'install');
      }),
  };
};

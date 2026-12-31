import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { thrownAwayMac } from './beside/thrown-away-mac.ts';
import { runningService } from './running-service.ts';

// The service with the real launchd, which knows one for each user and not one for each test. So this
// runs on a machine of GitHub's that is thrown away afterwards, and refuses to run on any other. The
// job sends the public relay's name to that machine itself. `pnpm run e2e:service`.
thrownAwayMac();

export const { until, pidOf } = runningService;

export const service = `gui/${String(process.getuid?.())}/me.fluxagent.fluxd`;
export const file = join(homedir(), 'Library/LaunchAgents/me.fluxagent.fluxd.plist');

export interface Installed {
  readonly program: string;
  readonly data: string;
  readonly output: () => Promise<string>;
  readonly fluxd: (...args: readonly string[]) => { status: number | null; said: string };
}

export const endService = (t: TestContext): void => {
  thrownAwayMac();
  t.after(() => {
    spawnSync('/bin/launchctl', ['bootout', service]);
  });
};

export const typed =
  (starter: string, data: string): Installed['fluxd'] =>
  (...args) => {
    const { status, stdout, stderr } = spawnSync(starter, args, {
      encoding: 'utf8',
      env: { ...process.env, FLUXD_DATA: data, FLUX_TOKEN: 'not for the service' },
    });
    return { status, said: `${stdout}${stderr}` };
  };

export const succeeds = ({ fluxd }: Installed, ...args: readonly string[]): string => {
  const { status, said } = fluxd(...args);
  assert.equal(status, 0, said);
  return said;
};

// By this line fluxd knows whose service it is. macOS promises nothing about it, so the log shows it.
export const namesItsFile = (): void => {
  const said = execFileSync('/bin/launchctl', ['print', service], { encoding: 'utf8' });
  const lines = said.split('\n').filter((line) => line.includes('path = '));
  console.log(`launchctl print says:\n${lines.join('\n')}`);
  assert.ok(lines.includes(`\tpath = ${file}`), 'launchd names the file of the service');
};

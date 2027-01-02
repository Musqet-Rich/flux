import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

import type { Installed } from './install-fluxd.ts';
import { runningService } from './running-service.ts';
import { thrownAwayLinux } from './thrown-away-linux.ts';

// The service with the real systemd, as `service-here.ts` has it with launchd. `pnpm run e2e:service-linux`.
thrownAwayLinux();

const user = String(process.getuid?.());
const unit = 'me.fluxagent.fluxd.service';
const file = join(homedir(), '.config/systemd/user', unit);
const wants = join(dirname(file), 'default.target.wants', unit);
const env = { ...process.env, XDG_RUNTIME_DIR: `/run/user/${user}` };

const ask = (...args: readonly string[]): { status: number | null; said: string } => {
  thrownAwayLinux();
  const { status, stdout, stderr } = spawnSync('systemctl', ['--user', ...args], {
    encoding: 'utf8',
    env,
  });
  return { status, said: `${stdout}${stderr}` };
};

// As the administrator of this machine, who needs no password here.
const asRoot = (...args: readonly string[]): void => {
  thrownAwayLinux();
  execFileSync('sudo', args, { stdio: 'inherit' });
};

// What a command said that has to go well.
const succeeds = ({ fluxd }: Pick<Installed, 'fluxd'>, ...args: readonly string[]): string => {
  const { status, said } = fluxd(...args);
  assert.equal(status, 0, said);
  return said;
};

export const systemdHere = {
  ...runningService,
  succeeds,
  // For what asks for a service itself.
  guard: thrownAwayLinux,
  unit,
  file,
  wants,
  ask,
  isLingering: (): boolean =>
    spawnSync('loginctl', ['show-user', user, '--property=Linger'], {
      encoding: 'utf8',
    }).stdout.trim() === 'Linger=yes',
  // All of this user ends and begins again with nobody logged in, as when the computer is started.
  startAnew: (): void => {
    asRoot('systemctl', 'restart', `user@${user}.service`);
  },
  endAfter: (t: TestContext): void => {
    thrownAwayLinux();
    t.after(() => {
      ask('stop', unit);
      for (const path of [wants, file]) rmSync(path, { force: true });
      ask('daemon-reload');
    });
  },
  // What systemd itself finds wrong with the file.
  verified: (): void => {
    const { status, stdout, stderr } = spawnSync('systemd-analyze', ['--user', 'verify', file], {
      encoding: 'utf8',
      env,
    });
    assert.deepEqual({ status, said: `${stdout}${stderr}` }, { status: 0, said: '' });
  },
};

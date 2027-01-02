import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { type StandInSystemd, standInSystemd } from '../../test/stand-in-systemd.ts';
import { unitFile } from '../service/unit-file.ts';
import { systemdToRemove } from './systemd-to-remove.ts';

// `fluxd remove` where systemd has the service.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

interface OnLinux {
  readonly world: RemoveWorld;
  readonly systemd: StandInSystemd;
  readonly file: string;
  readonly launchd: ReturnType<typeof systemdToRemove>;
}

const onLinux = async (): Promise<OnLinux> => {
  const world = await removeWorld(installer);
  const systemd = standInSystemd(join(dirname(world.home), 'systemd'), world.home);
  const { home, places } = world;
  const launchd = systemdToRemove({ uid: 501, home, starter: places.starter }, systemd.programs);
  return { world, systemd, file: unitFile.pathIn(world.home), launchd };
};
const unitOf = ({ world: { home }, file }: OnLinux, starter: string): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, unitFile.write({ starter, home, env: {} }));
};
const isLoaded = ({ systemd }: OnLinux, file: string): void => {
  systemd.put('loaded', `ActiveState=active\nMainPID=77\nFragmentPath=${file}\n`);
};

test('ends the service, takes its file away, and says that lingering stays', async () => {
  const on = await onLinux();
  unitOf(on, on.world.places.starter);
  isLoaded(on, on.file);
  on.systemd.put('lingers');
  const { code, screen } = await on.world.remove({ launchd: on.launchd });
  expect(code).toBe(0);
  expect(screen).toContain('fluxd is removed.');
  expect(screen).toContain('type: loginctl disable-linger 501\n');
  expect(existsSync(on.file)).toBe(false);
  expect(on.systemd.done()).toEqual([
    `--user stop --no-block ${unitFile.unit}`,
    '--user daemon-reload',
  ]);
  expect(existsSync(on.world.places.program)).toBe(false);
});

test('one that is stopped goes too', async () => {
  const on = await onLinux();
  unitOf(on, on.world.places.starter);
  expect((await on.world.remove({ launchd: on.launchd })).screen).toContain('fluxd is removed.');
  expect(existsSync(on.file)).toBe(false);
  expect(on.systemd.done()).toEqual(['--user daemon-reload']);
});

test('without its file it also goes where systemd does not answer', async () => {
  const on = await onLinux();
  on.systemd.put('silent');
  const { screen } = await on.world.remove({ launchd: on.launchd });
  expect(screen).toContain('fluxd is removed.');
  expect(screen).not.toContain('linger');
});

test.each(['active', 'activating'])(
  'one that is %s without its file is in the way',
  async (state) => {
    // Somebody deleted the file, and systemd goes on with what it has loaded.
    const on = await onLinux();
    on.systemd.put('loaded', `ActiveState=${state}\nMainPID=0\nFragmentPath=${on.file}\n`);
    const before = on.world.made();
    await expect(on.world.remove({ launchd: on.launchd })).rejects.toThrow(
      `end the service with: systemctl --user stop ${unitFile.unit}`,
    );
    expect(on.world.made()).toEqual(before);
  },
);

test('with its file and no answer nothing is changed', async () => {
  const on = await onLinux();
  unitOf(on, on.world.places.starter);
  on.systemd.put('silent');
  const before = on.world.made();
  await expect(on.world.remove({ launchd: on.launchd })).rejects.toThrow('systemd does not answer');
  expect(on.world.made()).toEqual(before);
});

test('the service of another fluxd is no hindrance where systemd does not answer', async () => {
  const on = await onLinux();
  unitOf(on, join(on.world.home, 'other/fluxd'));
  on.systemd.put('silent');
  const { screen } = await on.world.remove({ launchd: on.launchd });
  expect(screen).toContain(`The service in ${on.file} is of another fluxd, so it stays.`);
  expect(existsSync(on.file)).toBe(true);
});

test('the service of another fluxd goes on', async () => {
  const on = await onLinux();
  unitOf(on, join(on.world.home, 'other/fluxd'));
  isLoaded(on, on.file);
  const { screen } = await on.world.remove({ launchd: on.launchd });
  expect(screen).toContain(`The service in ${on.file} is of another fluxd, so it stays.`);
  expect(existsSync(on.file)).toBe(true);
  expect(on.systemd.done()).toEqual([]);
});

test('there is none for root, or where systemd does not run', async () => {
  const { world, systemd } = await onLinux();
  const at = { home: world.home, starter: world.places.starter };
  expect(systemdToRemove({ ...at, uid: 0 }, systemd.programs)).toBeUndefined();
  expect(systemdToRemove({ ...at, uid: 501 })).toBeUndefined();
});

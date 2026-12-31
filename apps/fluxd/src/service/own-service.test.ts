import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import type { InstalledFluxd } from '../../test/installed-fluxd.ts';
import { installedFluxd } from '../../test/installed-fluxd.ts';
import { typedService, type Typed } from '../../test/typed-service.ts';
import type { ServiceCommand } from './service-command.ts';
import { serviceFile } from './service-file.ts';

// Whose service it is, and who may change it. launchctl is a stand-in.

let fluxd: InstalledFluxd;
let env: Record<string, string>;
let given = '';
let file = '';
beforeEach(async () => {
  fluxd = await installedFluxd();
  given = fluxd.node('node', '24.11.0');
  env = { PATH: given };
  file = serviceFile.pathIn(fluxd.home);
});

const service = `gui/501/${serviceFile.label}`;
// What launchctl was asked besides looking.
const done = (): string[] => fluxd.asked().filter((line) => !line.startsWith('print '));

const typed = (command: ServiceCommand): Promise<Typed> => typedService(fluxd, env, command);

const isLoaded = (): void => {
  writeFileSync(join(fluxd.home, 'launchd/loaded'), 'x = {\n\tpid = 77\n}\n');
};

test.each(['install', 'remove'] as const)(
  '%s ends no service whose file is not in this home folder',
  async (command) => {
    isLoaded();
    await expect(typed(command)).rejects.toThrow('its file is not in this home folder');
    expect(done()).toEqual([]);
    expect(existsSync(file)).toBe(false);
    const { code, screen } = await typed('status');
    expect(code).toBe(1);
    expect(screen).toContain('its file is not in this home folder');
    expect(screen).not.toContain('service install');
  },
);

test.each(['install', 'remove'] as const)(
  '%s ends no service of another installed fluxd',
  async (command) => {
    const other = fluxd.script(join(fluxd.home, 'other/fluxd'), '');
    const text = serviceFile.write({ starter: other, home: fluxd.home, env: {} });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    isLoaded();
    await expect(typed(command)).rejects.toThrow(`To take it away: '${other}' service remove`);
    const { screen } = await typed('status');
    expect(screen).toContain('The service is that of another installed fluxd');
    expect(screen).not.toContain('service install');
    rmSync(other);
    await expect(typed(command)).rejects.toThrow(`launchctl bootout ${service}; rm '${file}'`);
    expect(done()).toEqual([]);
    expect(readFileSync(file, 'utf8')).toBe(text);
  },
);

test.each(['install', 'remove'] as const)(
  '%s ends no service that came from another file, though one of this fluxd is here',
  async (command) => {
    await typed('install');
    const asked = done();
    const other = join(fluxd.home, 'another home/service.plist');
    writeFileSync(join(fluxd.home, 'launchd/loaded'), `x = {\n\tpath = ${other}\n\tpid = 77\n}\n`);
    await expect(typed(command)).rejects.toThrow('its file is not in this home folder');
    expect(done()).toEqual(asked);
    const { code, screen } = await typed('status');
    expect(code).toBe(1);
    expect(screen).toContain('its file is not in this home folder');
    expect(screen).not.toMatch(/service install|process 77/u);
    // The same file by another path is this one.
    mkdirSync(dirname(other));
    symlinkSync(file, other);
    expect((await typed(command)).code).toBe(0);
  },
);

test.each(['install', 'remove'] as const)(
  '%s touches no file that no fluxd wrote, and no link',
  async (command) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, 'something else');
    isLoaded();
    await expect(typed(command)).rejects.toThrow('was not written by fluxd');
    expect(readFileSync(file, 'utf8')).toBe('something else');
    const other = `${file}.other`;
    writeFileSync(other, serviceFile.write({ starter: fluxd.starter, home: 'x', env: {} }));
    rmSync(file);
    symlinkSync(other, file);
    await expect(typed(command)).rejects.toThrow('was not written by fluxd');
    expect([file, other].every((path) => existsSync(path))).toBe(true);
    expect(done()).toEqual([]);
  },
);

test('a change by hand is not lost, and `remove` is the way to be rid of it', async () => {
  await typed('install');
  const changed = readFileSync(file, 'utf8').replace('<integer>10<', '<integer>60<');
  writeFileSync(file, changed);
  await expect(typed('install')).rejects.toThrow('was changed since fluxd wrote it');
  expect(readFileSync(file, 'utf8')).toBe(changed);
  expect((await typed('status')).screen).toContain('was changed since fluxd wrote it');
  await typed('remove');
  expect((await typed('install')).code).toBe(0);
});

test('an agent does not take the service away', async () => {
  await typed('install');
  const asked = done();
  for (const name of ['FLUX_SESSION', 'FLUXD_SESSION']) {
    env = { PATH: given, [name]: 'one' };
    // oxlint-disable-next-line no-await-in-loop -- they share the screen and the variables
    await expect(typed('remove')).rejects.toThrow('session of an agent');
  }
  expect(done()).toEqual(asked);
  expect(existsSync(file)).toBe(true);
});

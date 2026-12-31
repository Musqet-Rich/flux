import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { type InstalledFluxd, installedFluxd, type Ran } from '../../test/installed-fluxd.ts';
import { serviceFile } from './service-file.ts';

// `fluxd update --back` that was cut off, and is typed once more.

let fluxd: InstalledFluxd;
beforeEach(async () => {
  fluxd = await installedFluxd();
  const settings = { starter: fluxd.starter, home: fluxd.home, env: {} };
  fluxd.script(serviceFile.pathIn(fluxd.home), serviceFile.write(settings));
});

const back = (): Promise<Ran> => fluxd.run({}, 'update', '--back');
const wentBack = ['current 3.0.0-rc.1 24.11.0', 'back 3.0.0-rc.2', 'highest 3.0.0-rc.2'] as const;

// The service, with a process that `ps` shows as this version.
const serviceRuns = (version: string): void => {
  const file = join(fluxd.program, 'versions', version, 'fluxd.mjs');
  const child = spawn('/bin/sh', ['-c', 'read -r _', file, 'service', 'run'], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  onTestFinished(() => void child.kill('SIGKILL'));
  const state = `x = {\n\tstate = running\n\tpid = ${String(child.pid)}\n}\n`;
  writeFileSync(join(fluxd.home, 'launchd/loaded'), state);
};
const kills = (): number => fluxd.asked().filter((line) => line.startsWith('kill ')).length;

test('after the switch: the service that still runs the other version is told', async () => {
  fluxd.inForce(...wentBack);
  serviceRuns('3.0.0-rc.2');
  const { code, out, error } = await back();
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).toBe(
    'fluxd 3.0.0-rc.1 is in force already, but the service still ran another version.\nThe service goes on with it in a few seconds.\n',
  );
  expect(kills()).toBe(1);
});

test('a service that runs the version in force is left alone', async () => {
  fluxd.inForce(...wentBack);
  serviceRuns('3.0.0-rc.1');
  const { code, out, error } = await back();
  expect({ code, out }).toEqual({ code: 1, out: '' });
  expect(error).toContain('was gone back to from 3.0.0-rc.2 already, so nothing was changed.');
  expect(kills()).toBe(0);
});

// Each has a tool of the system end the starter as it is called for the first time.
test.each(['ps', 'tr', 'grep', 'sync', 'mv', 'id'])(
  'killed at `%s`: one of the two is in force, and the next time ends well',
  async (tool) => {
    const bin = join(fluxd.home, 'tools');
    const mark = join(fluxd.home, 'killed');
    fluxd.script(
      join(bin, tool),
      `#!/bin/sh\n[ -f '${mark}' ] || { : >'${mark}'; kill -9 "$(cat '${mark}.pid')"; sleep 1; }\nPATH=/usr/bin:/bin:/usr/sbin:/sbin exec ${tool} "$@"\n`,
    );
    const text = fluxd.read(fluxd.starter).replace('PATH=/usr/bin:', `PATH='${bin}':/usr/bin:`);
    // `$$$$` is the way to write `$$` there.
    fluxd.script(
      fluxd.starter,
      text.replace('set -u\n', `set -u\nprintf %s $$$$ >'${mark}.pid'\n`),
    );
    serviceRuns('3.0.0-rc.2');
    const child = spawn(fluxd.starter, ['update', '--back'], {
      env: { HOME: fluxd.home },
      stdio: 'ignore',
    });
    await once(child, 'exit');
    expect(child.signalCode).toBe('SIGKILL');
    expect(existsSync(mark)).toBe(true);
    const between = fluxd.read(join(fluxd.program, 'in-force'));
    expect(between).toMatch(
      /^current 3\.0\.0-rc\.2 .*\nbefore .*\nhighest .*\n$|^current 3\.0\.0-rc\.1 .*\nback .*\nhighest .*\n$/u,
    );
    expect(await back()).toMatchObject({ code: 0, error: '' });
    expect(fluxd.read(join(fluxd.program, 'in-force'))).toBe(
      wentBack.map((line) => `${line}\n`).join(''),
    );
    expect(kills()).toBe(1);
    expect(readdirSync(fluxd.program).toSorted()).toEqual(['fluxd', 'in-force', 'versions']);
  },
);

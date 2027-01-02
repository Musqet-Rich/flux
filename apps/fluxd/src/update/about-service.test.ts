import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { type InstalledFluxd, installedFluxd } from '../../test/installed-fluxd.ts';
import { unitFile } from '../service/unit-file.ts';
import { aboutBack } from './about-back.ts';

let fluxd: InstalledFluxd;
beforeEach(async () => {
  fluxd = await installedFluxd();
});
const about = (): Promise<string> => {
  const file = join(fluxd.program, 'versions/3.0.0-rc.1/fluxd.mjs');
  return aboutBack({ env: {}, home: fluxd.home, file });
};
const unit = (starter: string, env = {}): void => {
  const text = unitFile.write({ starter, home: fluxd.home, env });
  fluxd.script(unitFile.pathIn(fluxd.home), text);
};

test('says what its own service on Linux needs of an old starter, with data or without', async () => {
  // Those of the first candidates do not name systemd.
  fluxd.script(fluxd.starter, '#!/bin/sh\n');
  unit(fluxd.starter);
  expect(await about()).toMatch(
    /^fluxd is a service here, .*the turns that run: fluxd service install\n$/u,
  );
  const data = join(fluxd.home, '.fluxd');
  mkdirSync(data, { mode: 0o700 });
  writeFileSync(join(data, 'moving'), '{"out":"x.aside-2","format":2}');
  expect(await about()).toMatch(/^The data in .*\nfluxd is a service here, .*\n$/u);
  unit('/other/fluxd');
  expect(await about()).not.toContain('a service here');
  fluxd.script(unitFile.pathIn(fluxd.home), 'something else');
  expect(await about()).not.toContain('a service here');
});

test('says nothing of it if the starter of today is there, which sees to it', async () => {
  unit(fluxd.starter);
  expect(await about()).toBe('');
});

test('looks at the data folder that its service on Linux has', async () => {
  const data = join(fluxd.home, 'another place');
  mkdirSync(data, { mode: 0o700 });
  writeFileSync(join(data, 'moving'), '{"out":"x.aside-2","format":2}');
  unit(fluxd.starter, { FLUXD_DATA: data });
  expect(await about()).toContain(`The data in ${data} was being moved`);
  unit('/other/fluxd', { FLUXD_DATA: data });
  expect(await about()).toBe('');
});

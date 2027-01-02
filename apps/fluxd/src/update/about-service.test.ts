import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { installedFluxd } from '../../test/installed-fluxd.ts';
import { unitFile } from '../service/unit-file.ts';
import { aboutBack } from './about-back.ts';

test('says what its own service on Linux needs, with data or without', async () => {
  const fluxd = await installedFluxd();
  const file = join(fluxd.program, 'versions/3.0.0-rc.1/fluxd.mjs');
  const about = (): Promise<string> => aboutBack({ env: {}, home: fluxd.home, file });
  const unit = (starter: string): void => {
    const text = unitFile.write({ starter, home: fluxd.home, env: {} });
    fluxd.script(unitFile.pathIn(fluxd.home), text);
  };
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

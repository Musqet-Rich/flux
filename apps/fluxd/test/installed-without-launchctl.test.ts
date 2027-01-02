import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxedWorld } from './boxed-world.ts';
import { bundled } from './install-script.ts';
import { version } from './install-world.ts';
import { noLaunchctl } from './no-launchctl.ts';

// What it comes to on a Mac, and elsewhere, where a fluxd of a test finds no systemd.
const end =
  process.platform === 'darwin'
    ? 'launchd did not take the service (there is no launchctl in a test. It was asked to: bootstrap gui/'
    : 'there is no systemd here that fluxd could be a service of';

test('the real fluxd, installed as on a Mac, ends at what stands in for launchctl', async () => {
  const [installer, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    bundled('src/index.ts', version),
  ]);
  const world = await boxedWorld(installer, fluxd);
  // Nothing is started unless this holds.
  for (const text of [installer, fluxd, world.starter, String(world.script())]) {
    expect(text).not.toContain(noLaunchctl.real);
  }
  const ran = await world.type({ args: ['--keep-box'], platform: 'darwin', uid: 501 });
  expect(`${ran.out}${ran.error}`).toContain(end);
  const made = readFileSync(join(world.places.versions, version, 'fluxd.mjs'), 'utf8');
  expect(made).toBe(fluxd);
}, 40_000);

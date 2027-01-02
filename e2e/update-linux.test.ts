import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { unitFile } from '../apps/fluxd/src/service/unit-file.ts';
import { releasedFluxd } from '../apps/fluxd/test/released-fluxd.ts';
import { updatableFluxd } from '../apps/fluxd/test/updatable-fluxd.ts';
import { emptyFolder } from './test/empty-folder.ts';
import { systemdHere } from './test/systemd-here.ts';

// `fluxd update` with the real systemd, and a stand-in for GitHub on this computer.

const { file, unit, ask, until } = systemdHere;

await test('fluxd update as a service ends it, and systemd starts the new version', async (t) => {
  systemdHere.endAfter(t);
  const later = (end: () => Promise<void>): void => {
    t.after(end);
  };
  const { installed, github, versions, publish, inForce } = await updatableFluxd(later);
  const program = await releasedFluxd(github, later);
  const [old, next] = ['3.0.0-rc.2', '3.0.0-rc.3'];
  installed.script(join(versions, old, 'fluxd.mjs'), program(old));
  publish(next, { program: program(next) });
  const data = join(await emptyFolder(t), 'data');
  const env = { PATH: join(installed.home, 'bin'), FLUXD_DATA: data };
  // This one does not know systemd, so that no other test can ask for a service by it.
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, unitFile.write({ starter: installed.starter, home: installed.home, env }));
  assert.equal(ask('daemon-reload').status, 0);
  assert.equal(ask('start', unit).status, 0);
  const starts = (version: string): Promise<true> =>
    until(`${version} runs`, async () => {
      if (!existsSync(join(data, 'fluxd-output.txt'))) return null;
      const [, its = ''] = (await readFile(join(data, 'fluxd-output.txt'), 'utf8')).split(
        `starting fluxd ${version}\n`,
      );
      return its.includes('data folder') ? true : null;
    });
  await starts(old);
  const { code, out, error } = await installed.run(env, 'update');
  assert.equal(code, 0, `${out}${error}`);
  assert.match(out, /3\.0\.0-rc\.3 is in force\. fluxd ends now/u);
  await starts(next);
  assert.match(inForce(), /^current 3\.0\.0-rc\.3 [\d.]+\nbefore 3\.0\.0-rc\.2 /u);
  assert.match(ask('show', unit, '--property=NRestarts').said, /^NRestarts=1$/mu);
});

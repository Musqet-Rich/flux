import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { built } from './built.ts';
import { startRelay } from './start-relay.ts';
import { emptyFolder } from './test/empty-folder.ts';
import { program } from './test/program.ts';

// The built fluxd as a person has it who installed it: its files alone, and Node. Run by
// `pnpm run e2e`, which builds first.

const above = (folder: string): string[] =>
  dirname(folder) === folder ? [folder] : [folder, ...above(dirname(folder))];

await test('its files alone start and reach a relay', { timeout: 30_000 }, async (t) => {
  const { address } = await startRelay(t, {});
  const folder = await emptyFolder(t);
  const place = join(folder, 'program');
  await cp(dirname(built('fluxd')), place, { recursive: true });
  assert.deepEqual((await readdir(place)).toSorted(), ['fluxd.mjs', 'licences.txt', 'starter.sh']);
  assert.match(await readFile(join(place, 'licences.txt'), 'utf8'), /^ws \d.*Permission/msu);
  await Promise.all(
    above(place).map((one) => assert.rejects(stat(join(one, 'node_modules')), { code: 'ENOENT' })),
  );

  const file = join(place, 'fluxd.mjs');
  const env = {
    HOME: join(folder, 'home'),
    PATH: '/usr/bin:/bin',
    FLUXD_DATA: join(folder, 'data'),
    FLUXD_RELAY: address,
  };
  const first = await program.fluxd(t, env, file);
  const members = execFileSync(process.execPath, [file, 'members'], { encoding: 'utf8', env });
  const id = /^this box, full box, .*\n\s+id ([\w-]{22})$/mu.exec(members)?.[1];
  assert.ok(id !== undefined, members);
  first.child.kill('SIGTERM');
  assert.equal(await first.ended, 0);

  // Somebody who waits in its room is told by the relay when it comes.
  const guest = new WebSocket(`${address.replace('http:', 'ws:')}/v3/${id}`);
  t.after(() => {
    guest.close();
  });
  const comes = Promise.withResolvers<null>();
  const waits = Promise.withResolvers<null>();
  guest.addEventListener('message', ({ data }) => {
    if (data === '{"type":"no_host"}') waits.resolve(null);
    if (data === '{"type":"host_joined"}') comes.resolve(null);
  });
  await once(guest, 'open');
  guest.send(JSON.stringify({ v: 3, role: 'guest' }));
  await waits.promise;
  await program.fluxd(t, env, file);
  await comes.promise;
});

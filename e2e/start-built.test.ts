import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The builds start: what `pnpm run check` cannot see, since it runs the sources. Slice S12 puts
// the whole path (browser, relay, fluxd, scripted agent) here. Run by `pnpm run e2e`, which
// builds first. A free port and a made-up data folder, so nothing running here is touched.

const built = (app: string): string =>
  fileURLToPath(new URL(`../apps/${app}/dist/index.mjs`, import.meta.url));

await test('the built relay starts, answers and stops', { timeout: 30_000 }, async (t) => {
  const relay = spawn(process.execPath, [built('relay')], {
    env: { ...process.env, FLUX3_RELAY_PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => {
    relay.kill('SIGKILL');
  });
  const exited = once(relay, 'exit');

  // A relay that dies before it listens closes its output, which ends this loop with no address.
  let address: string | undefined;
  for await (const line of createInterface({ input: relay.stdout })) {
    address = /listening on (http:\S+)$/u.exec(line)?.[1];
    if (address !== undefined) break;
  }
  assert.ok(address !== undefined, 'the relay never said where it listens');

  const response = await fetch(`${address}/healthz`);
  assert.deepEqual(await response.json(), { ok: true, protocol: 3 });

  relay.kill('SIGTERM');
  assert.deepEqual(await exited, [0, null]);
});

await test('the built fluxd starts on the folder it is given', () => {
  const folder = join(tmpdir(), 'fluxd-e2e-no-such-folder');
  const stdout = execFileSync(process.execPath, [built('fluxd')], {
    encoding: 'utf8',
    env: { ...process.env, FLUXD_DATA: folder },
    timeout: 30_000,
  });
  assert.equal(stdout, `fluxd, protocol 3, data folder ${folder}\n`);
});

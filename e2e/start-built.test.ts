import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import { askRelay } from './ask-relay.ts';
import { built } from './built.ts';
import { startRelay } from './start-relay.ts';

// The builds start: what `pnpm run check` cannot see, since it runs the sources. Slice S12 puts
// the whole path (browser, relay, fluxd, scripted agent) here. Run by `pnpm run e2e`, which
// builds first. A free port and a made-up data folder, so nothing running here is touched.

// So that no agent of whoever runs this is ever started.
const noAgents = join(import.meta.dirname, '../apps/fluxd/test/no-agents');
const path = [noAgents, process.env['PATH'] ?? ''].join(delimiter);

const roomPath = `/v3/${'A'.repeat(22)}`;

await test('the built relay starts, answers and stops', { timeout: 30_000 }, async (t) => {
  // An empty setting is none. Taken as a folder, it would serve the whole disk.
  const { relay, address, exited } = await startRelay(t, { FLUX3_APP_DIR: '' });

  const response = await fetch(`${address}/healthz`);
  const { ok, protocol } = (await response.json()) as Record<string, unknown>;
  assert.deepEqual({ ok, protocol }, { ok: true, protocol: 3 });

  const page = await fetch(address);
  assert.match(await page.text(), /<title>Flux<\/title>/u);
  assert.match(page.headers.get('content-security-policy') ?? '', /^default-src 'self';/u);

  const outside = await mkdtemp(join(tmpdir(), 'flux3-e2e-'));
  t.after(() => rm(outside, { recursive: true }));
  await writeFile(join(outside, 'outside.txt'), 'not for you');
  assert.equal((await fetch(`${address}${join(outside, 'outside.txt')}`)).status, 404);

  // A room without its box. The connection is still open when the relay is told to stop.
  const guest = new WebSocket(`${address.replace('http:', 'ws:')}${roomPath}`);
  const messages: unknown[] = [];
  const told = new Promise<void>((resolve) => {
    guest.addEventListener('message', ({ data }) => {
      messages.push(data);
      if (messages.length === 2) resolve();
    });
  });
  await once(guest, 'open');
  guest.send(JSON.stringify({ v: 3, role: 'guest' }));
  await told;
  assert.deepEqual(messages, ['{"ok":true}', '{"type":"no_host"}']);

  relay.kill('SIGTERM');
  assert.deepEqual(await exited, [0, null]);
});

await test('the built relay does what its settings say', { timeout: 30_000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'flux3-e2e-'));
  t.after(() => rm(folder, { recursive: true }));
  await writeFile(join(folder, 'index.html'), 'another app');
  const { relay, address, exited } = await startRelay(t, {
    FLUX3_APP_DIR: folder,
    FLUX3_TRUST_PROXY: '1',
  });
  assert.equal(await (await fetch(address)).text(), 'another app');

  // One address may connect 30 times a minute, so 31 get in only if each counts for itself.
  const clients = Array.from({ length: 31 }, (_, n) => `192.0.2.${n + 1}`);
  const statuses = await Promise.all(
    clients.map((client) => askRelay.joinFor(`${address}${roomPath}`, client)),
  );
  assert.deepEqual(new Set(statuses), new Set([101]));

  relay.kill('SIGINT');
  assert.deepEqual(await exited, [0, null]);
});

// Ends a relay with one signal and then the other, while half a request keeps it from ending by
// itself for a second.
const endTwice = async (
  t: TestContext,
  first: NodeJS.Signals,
  second: NodeJS.Signals,
): Promise<unknown[]> => {
  const { relay, address, exited } = await startRelay(t, {});
  await askRelay.half(address);
  const guest = new WebSocket(`${address.replace('http:', 'ws:')}${roomPath}`);
  await once(guest, 'open');
  const stopping = once(guest, 'close');
  relay.kill(first);
  await stopping;
  relay.kill(second);
  return exited;
};

await test('any second signal ends the built relay at once', { timeout: 30_000 }, async (t) => {
  assert.deepEqual(await endTwice(t, 'SIGTERM', 'SIGINT'), [null, 'SIGINT']);
  assert.deepEqual(await endTwice(t, 'SIGINT', 'SIGTERM'), [null, 'SIGTERM']);
});

await test('the built fluxd runs on the folder it is given, and again as the same box', async (t) => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'fluxd-e2e-')));
  t.after(() => rm(folder, { recursive: true }));
  const data = join(folder, 'data');
  // On a relay that is not there: nothing here may reach a real one.
  const relay = 'http://127.0.0.1:9';
  const env = { ...process.env, PATH: path, FLUXD_DATA: data, FLUXD_RELAY: relay };
  const startAndStop = async (): Promise<void> => {
    const fluxd = spawn(process.execPath, [built('fluxd')], {
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(() => {
      fluxd.kill('SIGKILL');
    });
    const exited = once(fluxd, 'exit');
    const [said] = await once(fluxd.stdout.setEncoding('utf8'), 'data');
    assert.equal(said, `fluxd, protocol 3, data folder ${data}\n`);
    const members = execFileSync(process.execPath, [built('fluxd'), 'members'], {
      encoding: 'utf8',
      env,
      timeout: 30_000,
    });
    assert.match(members, /^this box, full box, /u);
    fluxd.kill('SIGTERM');
    assert.deepEqual(await exited, [0, null]);
  };
  await startAndStop();
  const key = await readFile(join(data, 'key'));
  await startAndStop();
  assert.deepEqual(await readFile(join(data, 'key')), key);

  // What stops it is one plain line, not a stack.
  await rm(join(data, 'key'));
  const start = (): string =>
    execFileSync(process.execPath, [built('fluxd')], { encoding: 'utf8', env, timeout: 30_000 });
  assert.throws(start, (error: { status: number; stderr: string }) => {
    assert.equal(error.status, 1);
    assert.match(error.stderr, /^fluxd: .* has no key any more.*\n$/u);
    return true;
  });
});

// What a test run has set. The tests of the sources do without the full flush: the build cannot.
const asInTests = { NODE_ENV: 'test', VITEST: 'true', TEST: 'true' };

await test('the built fluxd waits for the drive at each commit, also in a test', async (t) => {
  const code = await readFile(built('fluxd'), 'utf8');
  const asked = code.match(/\w*fullfsync\b.{0,4}/gu);
  // The order is that of the bundle, and says nothing.
  assert.deepEqual(asked?.toSorted(), [
    'checkpoint_fullfsync = 1',
    'fullfsync = 1',
    'fullfsync = 1',
  ]);

  const folder = await realpath(await mkdtemp(join(tmpdir(), 'fluxd-e2e-')));
  t.after(() => rm(folder, { recursive: true }));
  const env = {
    ...process.env,
    ...asInTests,
    PATH: path,
    FLUXD_DATA: join(folder, 'data'),
    FLUXD_RELAY: 'http://127.0.0.1:9',
  };
  const says = new URL('test/say-writes.ts', import.meta.url).href;
  const fluxd = spawn(process.execPath, ['--import', says, built('fluxd')], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => {
    fluxd.kill('SIGKILL');
  });
  const said: string[] = [];
  fluxd.stdout.setEncoding('utf8').on('data', (text: string) => {
    said.push(text);
  });
  await once(fluxd.stdout, 'data');
  fluxd.kill('SIGTERM');
  assert.deepEqual(await once(fluxd, 'close'), [0, null]);
  const files = said.join('').split('\n');
  // synchronous (2 is FULL, 3 is EXTRA), fullfsync, checkpoint_fullfsync.
  assert.deepEqual(
    new Set(files.filter((line) => line.startsWith('log.db'))),
    new Set(['log.db only reads', 'log.db 2 1 1']),
  );
  assert.deepEqual(
    new Set(files.filter((line) => line.startsWith('members'))),
    new Set(['members.db 3 1 0']),
  );
});

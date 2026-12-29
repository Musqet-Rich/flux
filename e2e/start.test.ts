import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { cp, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { setInterval as every } from 'node:timers/promises';

import { built } from './built.ts';
import type { Started } from './test/start-script.ts';
import { startScript } from './test/start-script.ts';

// `pnpm start`, which somebody types who wants to try Flux beside V2. Run by `pnpm run e2e`, which
// builds first. A free port, a made-up home, and a PATH without a `claude`.

const { file: script, madeUpHome, start } = startScript;

const addressIn = (said: string): string => /running at (http:\S+)/u.exec(said)?.[1] ?? '';

const isAnswered = async (address: string): Promise<boolean> => {
  try {
    return (await fetch(address)).ok;
  } catch {
    return false;
  }
};

const partOf = ({ child }: Started, app: 'fluxd' | 'relay'): number =>
  Number(
    execFileSync('pgrep', ['-P', String(child.pid), '-f', `apps/${app}`], { encoding: 'utf8' }),
  );
const fluxdOf = (all: Started): number => partOf(all, 'fluxd');

const limit = { timeout: 20_000 };

await test('starts all, sends fluxd to the relay here, and Ctrl-C ends all', limit, async (t) => {
  const { home, env } = await madeUpHome(t);
  const typedIn = {
    ...env,
    FLUX_VERSION: 'of V2',
    FLUX_DATA_DIR: join(home, 'v2'),
  };
  const all = start(t, typedIn);
  const address = addressIn(await all.until('Ctrl-C'));
  assert.match(await (await fetch(address)).text(), /<title>Flux<\/title>/u);
  const relay = execFileSync(process.execPath, [built('fluxd'), 'relay'], {
    encoding: 'utf8',
    env,
  });
  assert.ok(relay.includes(`The relay of this box is ${address}\n`), relay);

  const seen = execFileSync('ps', ['eww', '-p', String(fluxdOf(all))], { encoding: 'utf8' });
  assert.match(seen, / FLUX_DATA_DIR=/u);
  assert.doesNotMatch(seen, / FLUX_VERSION=/u);
  // Else a relay that was stored earlier would come first.
  assert.match(seen, / FLUXD_RELAY_ONLY=1(?: |$)/mu);
  // Ctrl-C at a terminal goes to a whole group, and is not for fluxd and its agents.
  const group = execFileSync('ps', ['-o', 'pgid=', '-p', String(fluxdOf(all))]);
  assert.equal(Number(group), fluxdOf(all));

  // Typed once, it comes twice: from the terminal and from pnpm.
  all.child.kill('SIGINT');
  await all.until('Stopping.');
  all.child.kill('SIGINT');
  const { code, said } = await all.ended;
  assert.equal(code, 0, said);
  // fluxd has ended by itself. If it is killed, this stays.
  assert.ok(!(await readdir(join(home, '.fluxd'))).includes('log.db-wal'));
  assert.match(said, /Stopping\.\nStopped\.\n$/u);
  assert.equal(await isAnswered(address), false);

  // Nobody holds the folder any more.
  const again = start(t, env);
  assert.ok(await isAnswered(addressIn(await again.until('Ctrl-C'))));
  again.child.kill('SIGTERM');
  assert.equal((await again.ended).code, 0);
});

await test('a port that is taken is said in one sentence', limit, async (t) => {
  const { env } = await madeUpHome(t);
  const other = createServer().listen(0, '127.0.0.1');
  t.after(() => other.close());
  await once(other, 'listening');
  const bound = other.address();
  const port = String(typeof bound === 'object' ? bound?.port : bound);
  const taken = await start(t, { ...env, FLUX3_RELAY_PORT: port }).ended;
  assert.deepEqual(taken, {
    code: 1,
    said: `flux relay: port ${port} is taken by another program. Stop that one, or set FLUX3_RELAY_PORT to a free port.\n`,
  });
  const v2 = await start(t, { ...env, FLUX3_RELAY_PORT: '8787' }).ended;
  assert.equal(v2.code, 1);
  assert.match(v2.said, /^flux relay: FLUX3_RELAY_PORT is 8787, which is V2's relay port;.*\n$/u);
});

await test('if one cannot start or ends, the other is ended', limit, async (t) => {
  const { home, env } = await madeUpHome(t);
  await writeFile(join(home, 'of somebody else'), '');
  const refused = await start(t, { ...env, FLUXD_DATA: home }).ended;
  assert.equal(refused.code, 1);
  assert.match(refused.said, /^fluxd: .* has other files in it/mu);
  assert.doesNotMatch(refused.said, /Flux V3 is running/u);

  const all = start(t, env);
  const address = addressIn(await all.until('Ctrl-C'));
  process.kill(fluxdOf(all), 'SIGKILL');
  const { code, said } = await all.ended;
  assert.equal(code, 1);
  assert.match(said, /One of the two has ended, so the other is stopped\.\n$/u);
  assert.equal(await isAnswered(address), false);

  const other = start(t, env);
  await other.until('Ctrl-C');
  process.kill(partOf(other, 'relay'), 'SIGKILL');
  assert.equal((await other.ended).code, 1);
});

await test('a second Ctrl-C does not wait for one that hangs', limit, async (t) => {
  const all = start(t, (await madeUpHome(t)).env);
  await all.until('Ctrl-C');
  process.kill(fluxdOf(all), 'SIGSTOP');
  all.child.kill('SIGINT');
  await all.until('Stopping.');
  // Not at once, as that would be the same Ctrl-C twice.
  for await (const _ of every(200)) {
    if (!all.child.kill('SIGINT')) break;
  }
  assert.equal((await all.ended).code, 0);
});

await test('killed itself, it takes both along', limit, async (t) => {
  const { env } = await madeUpHome(t);
  const all = start(t, env);
  await all.until('Ctrl-C');
  all.child.kill('SIGKILL');
  // Over once nobody holds what the two write to.
  await all.ended;
  const next = start(t, env);
  assert.match(await next.until('Ctrl-C'), /Flux V3 is running/u);
});

await test(
  'a session of V2 is no place for it, and fluxd alone is not started',
  limit,
  async (t) => {
    const { env } = await madeUpHome(t);
    const inV2 = await start(t, { ...env, FLUX_SESSION: 'of V2' }).ended;
    assert.equal(inV2.code, 1);
    assert.match(inV2.said, /^This is a session of V2/u);
    const alone = await start(t, env, join(script, '../fluxd.ts')).ended;
    assert.equal(alone.code, 2);
    assert.match(alone.said, /^Say what to do/u);
  },
);

await test('a window that is closed ends all too', limit, async (t) => {
  const all = start(t, (await madeUpHome(t)).env);
  const address = addressIn(await all.until('Ctrl-C'));
  const gone = once(all.child, 'exit');
  all.child.stdout.destroy();
  all.child.stderr.destroy();
  all.child.kill('SIGHUP');
  assert.deepEqual(await gone, [0, null]);
  assert.equal(await isAnswered(address), false);
});

await test('before the build it says what to run', limit, async (t) => {
  const { home, env } = await madeUpHome(t);
  await cp(script, join(home, 'scripts', 'start.ts'));
  assert.deepEqual(await start(t, env, join(home, 'scripts', 'start.ts')).ended, {
    code: 1,
    said: 'Flux is not built yet. Run `corepack pnpm run build` first.\n',
  });
});

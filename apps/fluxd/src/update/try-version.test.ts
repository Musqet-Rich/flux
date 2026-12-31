import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import type { UpdatableFluxd } from '../../test/updatable-fluxd.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';
import { placeRelease } from './place-release.ts';

// A release is started once before it can be put in force.

const [rc3, rc4] = ['3.0.0-rc.3', '3.0.0-rc.4'] as const;

// A program that says nothing and does not end.
const staysUp = "import { createServer } from 'node:net'; createServer().listen(0, '127.0.0.1');";

let fluxd: UpdatableFluxd;
let old = '';
beforeEach(async () => {
  fluxd = await updatableFluxd();
  old = fluxd.inForce();
});

test.each([
  ['ends with an error', 'process.exit(3)', 'It ended with 3.'],
  ['ends at a signal', 'process.kill(process.pid, "SIGTERM")', 'It ended with SIGTERM.'],
  ['says it is another', "console.log('fluxd 3.0.0-rc.30, x')", 'It did not say its version.'],
  ['says nothing at all', staysUp, 'It took too long.'],
  [
    'never stops talking',
    "import { writeSync } from 'node:fs'; for (;;) writeSync(1, 'x'.repeat(9999));",
    'It said too much.',
  ],
])('one that %s is not switched to', async (_, program, says) => {
  fluxd.publish(rc3, { program });
  const placing = await placeRelease(await fluxd.order({ limits: { trial: 3000 } }));
  expect(placing).toEqual({
    ok: false,
    why: 'does_not_start',
    says: `fluxd ${rc3} does not start on this box. ${says}`,
  });
  expect(fluxd.inForce()).toBe(old);
  fluxd.publish(rc4);
  expect(await placeRelease(await fluxd.order())).toMatchObject({ ok: true });
});

test('the trial gets no data folder of this box', async () => {
  const program = `import { writeFileSync } from 'node:fs';
writeFileSync(process.env.HOME + '/given', String(process.env.FLUXD_DATA) + process.argv.slice(2));
console.log('fluxd ${rc3}, x');`;
  fluxd.publish(rc3, { program });
  const env = { ...(await fluxd.order()).env, FLUXD_DATA: '/the/data' };
  expect(await placeRelease(await fluxd.order({ env }))).toMatchObject({ ok: true });
  const given = fluxd.installed.read(join(fluxd.installed.home, 'given'));
  expect(given).toBe('/dev/null/none--version');
});

test('ends during the trial when it is told to', async () => {
  fluxd.publish(rc3, { program: staysUp });
  const order = await fluxd.order();
  const stop = new AbortController();
  fluxd.github.answer(`/files/v${rc3}/starter.sh`, (answer) => answer.end('#!/bin/sh\n'));
  const placing = placeRelease({ ...order, signal: stop.signal });
  await expect.poll(() => fluxd.names()).toContain(rc3);
  stop.abort();
  expect(await placing).toMatchObject({ ok: false, why: 'unreachable' });
});

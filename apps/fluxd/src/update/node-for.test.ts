import { chmodSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import type { UpdatableFluxd } from '../../test/updatable-fluxd.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';
import { placeRelease } from './place-release.ts';

// Why there is no Node to go on with, which is a different thing to do for the person each time.

let fluxd: UpdatableFluxd;
beforeEach(async () => {
  fluxd = await updatableFluxd();
  fluxd.publish('3.0.0-rc.3');
});

const noStarter = {
  ok: false,
  why: 'not_usable',
  says: 'The starter of the installed fluxd did not answer. Install fluxd again.',
};
const noAnswer = {
  ok: false,
  why: 'not_usable',
  says: 'A Node on this box does not answer. Check that "node --version" works in a terminal, then try again.',
};

test.each([
  [
    'is gone',
    (starter: string): void => {
      rmSync(starter);
    },
  ],
  [
    'may not be run',
    (starter: string): void => {
      chmodSync(starter, 0o600);
    },
  ],
  [
    'ends with something else',
    (starter: string): void => {
      fluxd.installed.script(starter, '#!/bin/sh\nexit 2\n');
    },
  ],
])('a starter that %s is no Node that is too old', async (_, spoil) => {
  const order = await fluxd.order();
  const placing = await placeRelease(order);
  expect.assert(placing.ok);
  spoil(fluxd.installed.starter);
  expect(await placing.placed.switchTo()).toEqual(noStarter);
  expect(await placeRelease(order)).toEqual(noStarter);
});

// A Node that is started and says nothing, until the test is over.
const hang = (): (() => boolean) => {
  const { home, script, read } = fluxd.installed;
  const pid = join(home, 'pid');
  const stays = `require('node:net').createServer().listen(0, '127.0.0.1')`;
  script(
    join(home, 'bin/node'),
    `#!/bin/sh\necho $$ > '${pid}'\nexec '${process.execPath}' -e "${stays}"\n`,
  );
  onTestFinished(() => {
    process.kill(Number(read(pid)), 'SIGKILL');
  });
  return () => existsSync(pid) && read(pid).endsWith('\n');
};

test('a Node that does not answer is not one that is too old', async () => {
  hang();
  expect(await placeRelease(await fluxd.order({ limits: { starter: 1500 } }))).toEqual(noAnswer);
});

test('an update that is called off does not wait for a Node', async () => {
  const isAsked = hang();
  const stop = new AbortController();
  const placing = placeRelease(await fluxd.order({ signal: stop.signal }));
  await expect.poll(isAsked).toBe(true);
  stop.abort();
  expect(await placing).toMatchObject({ ok: false, why: 'unreachable' });
});

test('calling it off after it is placed does not stop the switch', async () => {
  const stop = new AbortController();
  const placing = await placeRelease(await fluxd.order({ signal: stop.signal }));
  expect.assert(placing.ok);
  stop.abort();
  expect(await placing.placed.switchTo()).toEqual({ ok: true });
});

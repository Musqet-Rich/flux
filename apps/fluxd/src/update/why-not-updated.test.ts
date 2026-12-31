// @full-writes
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { brokenPs } from '../../test/broken-ps.ts';
import { type WholeUpdate, wholeUpdate } from '../../test/whole-update.ts';
import { programLock } from './program-lock.ts';

// What the person reads in the app when the installed program is in the way of an update: the sentence of
// whoever found it, as it is.

const [old, next] = ['3.0.0-rc.2', '3.0.0-rc.3'] as const;

const cases: readonly (readonly [string, string, (fluxd: WholeUpdate['fluxd']) => unknown])[] = [
  [
    'others can write in its folder',
    'The folder of the installed fluxd is not one that only you can write in. Install fluxd again.',
    ({ installed }) => {
      chmodSync(installed.program, 0o777);
    },
  ],
  [
    'nothing says which version is in force',
    'Nothing says which fluxd is in force here. Install fluxd again.',
    ({ installed }) => {
      installed.inForce('nothing');
    },
  ],
  [
    'its starter does not work',
    'The starter of the installed fluxd did not answer. Install fluxd again.',
    ({ installed }) => installed.script(installed.starter, '#!/bin/sh\nexit 2\n'),
  ],
  [
    'a Node does not answer',
    'A Node on this box does not answer. Check that "node --version" works in a terminal, then try again.',
    ({ installed }) =>
      // It is ended by the time it may take, and its shell does nothing meanwhile.
      installed.script(join(installed.home, 'bin/node'), '#!/bin/sh\nexec /bin/sleep 3\n'),
  ],
  [
    '`ps` does not work',
    'The program "ps" does not work on this box, and an update needs it. Nothing was changed.',
    () => {
      onTestFinished(brokenPs(() => true));
    },
  ],
  [
    'the version is there with other bytes',
    `What is on this box as fluxd ${next} is not what was signed, or others can write in it, and it cannot be replaced now. Install fluxd again.`,
    ({ installed, versions }) => {
      installed.script(join(versions, next, 'fluxd.mjs'), 'other');
      // In use, or it would be cleared away.
      installed.inForce(`current ${old} 24.11.0`, `before ${next} 24.11.0`);
    },
  ],
  [
    'somebody goes back at the moment',
    'Another update or a way back is under way on this box, which can take up to 15 minutes. Try again later.',
    ({ installed }) => {
      const release = programLock(installed.program);
      expect.assert(release !== undefined);
      onTestFinished(release);
    },
  ],
];

test.each(cases)('%s', async (_, why, spoil) => {
  const { box, fluxd, here } = await wholeUpdate(true, { starter: 1500 });
  fluxd.publish(next);
  spoil(fluxd);
  await box.start(old, here);
  const id = box.update();
  await expect.poll(() => box.result(id)?.state, { timeout: 4000 }).toBe('failed');
  expect(box.said()).toMatchObject({ state: 'failed', version: next, why });
  expect([box.updates()?.isPaused, box.mark(), box.faults]).toEqual([false, undefined, []]);
});

test('its installation is not whole: it says to install it again', async () => {
  const { box, fluxd, here } = await wholeUpdate();
  chmodSync(join(fluxd.installed.program, 'in-force'), 0);
  await box.start(old, here);
  const id = box.update();
  await expect.poll(() => box.result(id)?.state).toBe('failed');
  expect(box.said()?.why).toMatch(/Install fluxd again\.$/u);
});

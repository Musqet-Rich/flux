import type { Bench, OpenLine, SharedCheck } from '@flux/pretend-fluxd';
import { clocks, pretendFluxd, sharedChecks } from '@flux/pretend-fluxd';
import { expect, test } from 'vitest';

import { appAtRelay } from './app-at-relay.ts';
import { answerWith } from './pretend-box.ts';

// The checks that the pretend fluxd and the real one share, through the real seam and the real
// relay: whatever is in between changes nothing of what the design promises an app.

const boxId = (name: string): string => name.padEnd(22, '_');

const benchOn = async (): Promise<Bench> => {
  const { box, tab } = await appAtRelay();
  const fluxd = pretendFluxd({ pace: 10, clock: clocks.real });
  answerWith(box, fluxd);
  const seam = await tab();
  const attic = boxId('attic-laptop');
  return {
    // The checks send what no app of today would, so theirs takes more.
    open: (events) => seam.open(events) as unknown as OpenLine,
    box: boxId('harbour'),
    agent: 'claude',
    long: 'Take a long while',
    give: 'Give me the totals',
    changed: () => '/code/lantern',
    patience: 25_000,
    sleeper: {
      box: attic,
      sleep: () => {
        fluxd.sleep(attic);
      },
      wake: () => {
        fluxd.wake(attic);
      },
    },
  };
};

// Some checks run many turns, each frame of which is sealed, sent through the relay and opened. That
// is under a second, and much longer on a machine that is busy with other tests.
test.concurrent.each<SharedCheck>(sharedChecks)(
  '$section: $name',
  async ({ run }) => {
    await expect(run(await benchOn())).resolves.toBeUndefined();
  },
  30_000,
);

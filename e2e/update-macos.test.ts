import { test } from 'node:test';

import { tellWhy } from './test/beside/tell-why.ts';
import { clearMac } from './test/rehearsal/clear-mac.ts';
import { mend, removeAndInstall } from './test/rehearsal/mend-on-mac.ts';
import { arriveOnMac } from './test/rehearsal/person-on-mac.ts';
import { releasing } from './test/rehearsal/releasing.ts';
import { updateInTurn, wayBack } from './test/rehearsal/update-on-mac.ts';

// The part of the rehearsal that needs launchd, on a Mac of GitHub's: an update of the service that waits
// for a turn, a damaged one that the line in the notes mends, one that ends whenever launchd starts it, the
// way back, and taking it away. `pnpm run e2e:service`.

await test(
  'launchd goes on with an update, a mend, the way back and a new installation',
  { timeout: 600_000 },
  async (t) => {
    // Ahead of all else, as the service has to end before its folders go.
    clearMac(t);
    const world = await releasing.begin(t);
    // Less than the limit above, as nothing could be said after that one.
    await tellWhy.orTell(world.folder, 540_000, async () => {
      const person = await arriveOnMac(t, world);
      t.diagnostic('an update waits for a turn, and is told not to');
      await updateInTurn(person);
      t.diagnostic('a damaged one is mended by the line in the notes');
      await mend(person);
      t.diagnostic('one that ends at each start, and the way back');
      await wayBack(person);
      t.diagnostic('it is removed, and a new installation goes on with the box');
      await removeAndInstall(person);
    });
  },
);

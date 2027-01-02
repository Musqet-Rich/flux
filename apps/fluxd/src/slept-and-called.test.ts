// @full-writes
import { setTimeout as wait } from 'node:timers/promises';
import { beforeAll, expect, test, vi } from 'vitest';

import { boxesBench } from '../test/boxes-bench.ts';
import { bundledFluxd } from '../test/bundled-fluxd.ts';
import { person } from '../test/people.ts';
import { untilBox } from '../test/until-box.ts';

let program = '';
beforeAll(async () => {
  program = await bundledFluxd();
});

// Longer than a busy computer is late. Programs that stand still have no clock that a test could move.
const night = 16_000;

test('a box that has slept calls the others at once and hears what it has missed', async () => {
  const { boxes } = await boxesBench([program, program]);
  const [low, high] = boxes as [(typeof boxes)[0], (typeof boxes)[0]];
  const phone = await person();
  await high.before(({ members }) => members.add({ key: phone.key, type: 'app', name: 'Phone' }));
  await Promise.all([low.start(), high.start()]);
  await untilBox(await high.app(), low, ({ awake }) => awake);
  expect(await low.members()).toContain('Phone');
  const wake = low.sleep();
  await high.remove(phone.id);
  await wait(night);
  wake();
  // Its old line is dead, and it would not know that for more than a minute.
  await vi.waitFor(
    async () => {
      expect(await low.members()).not.toContain('Phone');
    },
    { interval: 100, timeout: 10_000 },
  );
}, 60_000);

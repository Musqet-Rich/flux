// @full-writes
import { beforeAll, expect, test } from 'vitest';

import { boxesBench } from '../test/boxes-bench.ts';
import { bundledFluxd } from '../test/bundled-fluxd.ts';
import { person } from '../test/people.ts';
import { untilBox } from '../test/until-box.ts';
import { callBox } from '../test/real-relay.ts';

let program = '';
beforeAll(async () => {
  program = await bundledFluxd();
});

const isAwake = ({ awake }: { awake: boolean }): boolean => awake;
const isAway = ({ awake }: { awake: boolean }): boolean => !awake;

test('what one box knows of members reaches the other, and so does a removal', async () => {
  const { relay, boxes } = await boxesBench([program, program]);
  const [low, high] = boxes as [(typeof boxes)[0], (typeof boxes)[0]];
  const phone = await person();
  // Only one of them has heard of it.
  await high.before(({ members }) => members.add({ key: phone.key, type: 'app', name: 'Phone' }));
  await Promise.all([low.start(), high.start()]);
  const [atLow, atHigh] = await Promise.all([low.app(), high.app()]);
  const [lowSees, highSees] = await Promise.all([
    untilBox(atLow, high, isAwake),
    untilBox(atHigh, low, isAwake),
  ]);
  for (const seen of [lowSees, highSees]) {
    expect(seen.features).toContain('boxes');
    expect(seen.version).toMatch(/^3\./u);
  }
  expect(await low.members()).toContain('Phone');

  const caller = await callBox(relay, phone, low);
  await caller.greet();
  await high.remove(phone.id);
  await caller.closed;
  expect(low.errors() + high.errors()).toBe('');
}, 30_000);

test('one box ends and comes back, and the other says so to its apps', async () => {
  const { boxes } = await boxesBench([program, program]);
  const [low, high] = boxes as [(typeof boxes)[0], (typeof boxes)[0]];
  await Promise.all([low.start(), high.start()]);
  const app = await low.app();
  const { last = 0 } = await untilBox(app, high, isAwake);
  await high.kill();
  const away = await untilBox(app, high, isAway);
  expect(away.last).toBeGreaterThanOrEqual(last);
  expect(away.features).toContain('boxes');
  const live = app.live('boxes').length;
  await high.start();
  await untilBox(app, high, isAwake);
  // Nobody has to ask for it.
  expect(app.live('boxes').slice(live)).toMatchObject([{ box: high.id, awake: true }]);
}, 30_000);

test('one box loses the relay and finds it again, and the other says so to its apps', async () => {
  const { boxes } = await boxesBench([program, program]);
  const [low, high] = boxes as [(typeof boxes)[0], (typeof boxes)[0]];
  await Promise.all([low.start(), high.start()]);
  const app = await high.app();
  await untilBox(app, low, isAwake);
  low.wire.cut();
  await untilBox(app, low, isAway);
  low.wire.mend();
  expect(await untilBox(app, low, isAwake)).toMatchObject({ awake: true });
}, 30_000);

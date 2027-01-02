import { beforeAll, expect, test, vi } from 'vitest';

import type { BenchBox } from '../../../fluxd/test/bench-box.ts';
import { boxesBench } from '../../../fluxd/test/boxes-bench.ts';
import { bundledFluxd } from '../../../fluxd/test/bundled-fluxd.ts';
import { person } from '../../../fluxd/test/people.ts';
import { realRelay } from '../../../fluxd/test/real-relay.ts';
import type { Connection } from '../../src/connection/connection.ts';
import { reached } from '../reached.ts';
import { pairedByWire } from './paired-by-wire.ts';

let program = '';
beforeAll(async () => {
  program = await bundledFluxd();
});

const sum = (counts: readonly number[]): number => counts.reduce((all, one) => all + one, 0);
// It is connected, and its box says so of all five.
const seesAll = async (app: Connection): Promise<void> => {
  await reached(
    app.boxes,
    ({ state, boxes }) =>
      state === 'ready' && boxes.length === 5 && boxes.every(({ awake }) => awake),
  );
};

test('five boxes and two apps at one address are back after a restart of the relay, without a storm of calls', async () => {
  // Setting it all up takes more calls than a minute has.
  const { relay, app, boxes } = await boxesBench(
    Array.from({ length: 5 }, () => program),
    { connectionsPerMinute: 1000 },
  );
  const second = await person();
  await Promise.all(
    boxes.map((box) =>
      box.before(({ members }) => members.add({ key: second.key, type: 'app', name: undefined })),
    ),
  );
  await Promise.all(boxes.map((box) => box.start()));
  const [first, next] = boxes as [BenchBox, BenchBox];
  const apps = await Promise.all([
    pairedByWire(relay.port, app, first),
    pairedByWire(relay.port, second, next),
  ]);
  await Promise.all(apps.map(({ connection }) => seesAll(connection)));
  const before = boxes.map(({ wire }) => wire.calls().length);

  await relay.stop();
  await Promise.all(
    apps.map(({ connection }) => reached(connection, ({ state }) => state !== 'ready')),
  );
  // With its own numbers: 30 new connections a minute.
  await realRelay(relay.port);
  await Promise.all(apps.map(({ connection }) => seesAll(connection)));
  // Each box in its room, and a line between every two.
  await vi.waitFor(
    () => {
      expect(sum(boxes.map(({ wire }) => wire.open()))).toBeGreaterThanOrEqual(5 + 10);
    },
    { interval: 50, timeout: 30_000 },
  );
  // Each came into its own room, and every two reached each other. What the relay refused does not count: with two
  // apps that look for their boxes as well, now and then one call too many comes within a minute.
  const pairs = boxes.flatMap(({ id, wire }, at) =>
    wire
      .calls()
      .slice(before[at])
      .filter(({ isRefused }) => !isRefused)
      .map(({ room }) => [id, room].toSorted().join(' ')),
  );
  expect(new Set(pairs).size).toBe(5 + 10);
  // One call for every two is enough. If the computer is slow both may call, but if most did the relay's 30 would
  // not do for long.
  expect(pairs.length).toBeLessThanOrEqual(5 + 10 + 5);
}, 60_000);

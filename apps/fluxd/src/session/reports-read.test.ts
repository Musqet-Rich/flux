import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { readWorld } from '../../test/read-world.ts';
import { sessionLog } from './session-log.ts';

test('what says that reports were read is no message, and stands with the end of the turn', async () => {
  const { box, add, read, report, manager, finish } = await readWorld();
  report(add('web', manager), 'r1');
  const turn = await box.running(manager);
  const given = (): string[] =>
    sessionLog({ box: BOX, log: box.store, now: () => 1000 }, manager)
      .given()
      .map(({ id }) => id);
  const before = given();
  await read();
  await finish();
  expect(box.bodies('queue', manager).at(-1)).toEqual({
    id: `${turn}-reports`,
    from: 'flux',
    what: 'reports_read',
    mode: 'queue',
    status: 'given',
    turn,
    reports: [{ id: 'r1' }],
    message: null,
  });
  expect(given()).toEqual(before);
  expect(box.queue(manager)).toEqual([]);
});

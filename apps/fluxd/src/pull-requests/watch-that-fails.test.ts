// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { seenAs } from '../../test/hand-github.ts';
import { openPullRequest as open, type WatchWorld, watchWorld } from '../../test/watch-world.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { LogStore } from '../log/log-store.ts';

const one = 'github.com/team/web#1';

let watch: WatchWorld;

beforeEach(async () => {
  watch = await watchWorld();
});
afterEach(async () => {
  await watch.done();
});

test('what goes wrong in fluxd itself is told as such, and it goes on', async () => {
  const faults = watch.keepFaults();
  watch.has([open(one)]);
  const wrong = new Error('wrong');
  vi.spyOn(watch.hub, 'ask').mockRejectedValueOnce(wrong);
  await watch.start();
  expect(faults).toEqual([wrong]);
  await watch.pass(1);
  expect(watch.hub.asked).toEqual([[one]]);
});

test('a log that cannot be read ends nothing: it is told, and looked at again', async () => {
  const faults = watch.keepFaults();
  watch.has([open(one)]);
  const wrong = new Error('wrong');
  const values = vi.fn<LogStore['values']>(watch.world.store.values).mockImplementationOnce(() => {
    throw wrong;
  });
  await watch.start({ ...watch.world.store, values: values as LogStore['values'] });
  expect([faults, watch.hub.asked]).toEqual([[wrong], []]);
  await watch.pass(1);
  expect(watch.hub.asked).toEqual([[one]]);
});

test('one session that cannot be written keeps no other from it, and is written later', async () => {
  const faults = watch.keepFaults();
  const other = watch.another('two');
  watch.has([open(one)]);
  watch.has([open(one)], other);
  watch.hub.answers = { seen: new Map([[one, seenAs()]]) };
  const wrong = new Error('wrong');
  const append = vi.fn<LogStore['append']>(watch.world.store.append).mockImplementationOnce(() => {
    throw wrong;
  });
  await watch.start({ ...watch.world.store, append });
  // A full disk is told by the sessions, and is no fault.
  expect(faults).toEqual([wrong]);
  const told = (): number =>
    [watch.now(), watch.now(other)].filter(([first]) => first?.title === 'Fix the clock').length;
  expect(told()).toBe(1);
  append.mockImplementationOnce(() => {
    throw new DiskFullError(new Error('made up'));
  });
  await watch.pass(1);
  expect(told()).toBe(1);
  await watch.pass(1);
  expect(told()).toBe(2);
  expect(faults).toEqual([wrong]);
});

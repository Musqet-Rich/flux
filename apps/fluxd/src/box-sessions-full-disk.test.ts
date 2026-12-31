// @full-writes
import { expect, test, vi } from 'vitest';

import { secret, sessionsWorld } from '../test/sessions-world.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { LogStore } from './log/log-store.ts';

test('a full disk is said once, and again only after there was room', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const append = vi.fn<LogStore['append']>(() => {
    throw new DiskFullError(new Error(secret));
  });
  run({ store: { ...store, append } });
  store.append([order()[1], order()[1]]);
  expect(await opened()).toEqual([]);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toMatch(/^the disk is full/u);
  append.mockImplementation(store.append);
  store.append([{ kind: 'setting', body: { name: 'settle-after', value: 5 } }]);
  expect(await opened()).toHaveLength(2);
  append.mockImplementation(() => {
    throw new DiskFullError(new Error(secret));
  });
  store.append([order()[1]]);
  await opened();
  expect(warnings).toHaveLength(2);
  expect(warnings[1]).toBe(warnings[0]);
});

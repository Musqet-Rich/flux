import { expect, onTestFinished, test, vi } from 'vitest';

import { HandServed } from '../../test/hand-served.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { servedVersion } from './served-version.ts';

interface World {
  served: HandServed;
  connection: Watchable<{ state: string }>;
  isVisible: Watchable<boolean>;
  newer: Watched<string | undefined>;
}

const begin = (): World => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const [connection, isVisible] = [watched({ state: 'connecting' }), watched(true)];
  const served = new HandServed();
  const { own, version: ask } = served;
  return {
    served,
    connection,
    isVisible,
    newer: servedVersion({ own, ask, connection, isVisible }),
  };
};
const settled = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

test('it is asked for whenever a box is reached, also one of another format', async () => {
  const { served, connection, newer } = begin();
  expect(served.asked).toBe(0);
  connection.set({ state: 'ready' });
  connection.set({ state: 'ready' });
  await settled();
  expect(served.asked).toBe(1);
  expect(newer.now()).toBeUndefined();
  served.is = '3.0.1';
  connection.set({ state: 'away' });
  connection.set({ state: 'refused' });
  await settled();
  expect(newer.now()).toBe('3.0.1');
});

test('and when somebody comes back to the page, but not each time', async () => {
  const { served, isVisible } = begin();
  isVisible.set(false);
  isVisible.set(true);
  isVisible.set(false);
  isVisible.set(true);
  expect(served.asked).toBe(1);
  await vi.advanceTimersByTimeAsync(60_000);
  isVisible.set(true);
  expect(served.asked).toBe(2);
});

test('an answer that says nothing takes nothing back, and an older app does', async () => {
  const { served, connection, newer } = begin();
  const reach = async (version?: string): Promise<string | undefined> => {
    served.is = version;
    connection.set({ state: 'away' });
    connection.set({ state: 'ready' });
    await settled();
    return newer.now();
  };
  expect(await reach('3.1.0')).toBe('3.1.0');
  expect(await reach()).toBe('3.1.0');
  expect(await reach('<b>9.0.0</b>')).toBeUndefined();
  expect(await reach('3.1.0')).toBe('3.1.0');
  expect(await reach('2.9.0')).toBeUndefined();
});

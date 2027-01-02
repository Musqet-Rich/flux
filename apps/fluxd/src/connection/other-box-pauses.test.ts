import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { calledBox, low } from '../../test/called-box.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

test('the pauses grow while calls fail, and begin again once this box is back at the relay', async () => {
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  const { other, callIn } = await calledBox(low);
  const fail = async (pause: number, count: number): Promise<void> => {
    (await callIn(pause)).socket.terminate();
    await vi.waitFor(() => {
      expect(pauses).toHaveBeenCalledTimes(count);
    });
  };
  await fail(1500, 2);
  for (const [at, pause] of [2000, 4000, 8000, 16_000, 30_000, 30_000].entries()) {
    const ms = pauses.mock.lastCall?.[1];
    expect(ms).toBeGreaterThanOrEqual(pause / 2);
    expect(ms).toBeLessThanOrEqual(pause);
    // oxlint-disable-next-line eslint/no-await-in-loop
    await fail(pause, at + 3);
  }
  other.online();
  expect(pauses.mock.lastCall?.[1]).toBeLessThanOrEqual(1500);
});

test('the pauses begin again after a line that was good for a minute', async () => {
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  const { line, seconds, callIn } = await calledBox(low);
  const fail = async (pause: number, count: number): Promise<void> => {
    (await callIn(pause)).socket.terminate();
    await vi.waitFor(() => {
      expect(pauses).toHaveBeenCalledTimes(count);
    });
  };
  await fail(1500, 2);
  await fail(2000, 3);
  // The pause before the next call is running, and by its end there is a line.
  const short = line('them');
  vi.advanceTimersByTime(4000);
  seconds(59);
  short.answering.gone();
  expect(pauses.mock.lastCall?.[1]).toBeGreaterThanOrEqual(2000);
  const good = line('them');
  vi.advanceTimersByTime(4000);
  seconds(60);
  good.answering.gone();
  expect(pauses.mock.lastCall?.[1]).toBeLessThanOrEqual(1500);
});

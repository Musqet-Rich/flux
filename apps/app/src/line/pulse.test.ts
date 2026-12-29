import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { hello, listen, world } from '../../test/line-world.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';

// Silence, and a phone that sleeps (2-messages-versions, 2.3).

const start = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({
    now: start,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const waits = ({ end }: ScriptedBox): number =>
  end.got.all.filter(({ type }) => type === 'unknown').length;

test('says something every 30 seconds at most, and a line on which the box does too stays', async () => {
  const { box, open } = await world();
  const { ends, frames } = await open();
  for (let round = 1; round <= 5; round += 1) {
    vi.advanceTimersByTime(30_000);
    void box.end.say(hello);
    // eslint-disable-next-line no-await-in-loop -- one after the other is what this is about
    await frames.count(round);
    // eslint-disable-next-line no-await-in-loop -- as above
    await vi.waitFor(() => {
      expect(waits(box)).toBeGreaterThanOrEqual(round);
    });
  }
  expect(ends.all).toEqual([]);
  // And not much more often either.
  expect(waits(box)).toBeLessThanOrEqual(8);
});

test('gives up after 75 seconds of silence', async () => {
  const { box, open } = await world();
  const { ends } = await open();
  vi.advanceTimersByTime(74_000);
  expect(ends.all).toEqual([]);
  vi.advanceTimersByTime(1000);
  expect(ends.all).toHaveLength(1);
  expect(box.end.isOver).toBe(true);
});

test('what the relay says is no sign of life of the box', async () => {
  const { relay, open } = await world();
  const { ends } = await open();
  await vi.advanceTimersByTimeAsync(40_000);
  relay.socket.say({ type: 'weather' });
  await vi.advanceTimersByTimeAsync(34_000);
  expect(ends.all).toEqual([]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(ends.all).toHaveLength(1);
});

test('a relay that never answers is given up after 20 seconds', async () => {
  const { relay, seam } = await world();
  relay.answers = false;
  const { ends, ...events } = listen();
  seam.open(events);
  await relay.sockets.count(1);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(ends.all).toEqual([]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(ends.all).toHaveLength(1);
});

test('after a sleep a silent line is closed as soon as the page is looked at', async () => {
  const { open } = await world();
  const { line, ends } = await open();
  // The timers of a phone that sleeps stand still, and its clock does not.
  vi.setSystemTime(start + 60_000);
  line.check?.(false);
  expect(ends.all).toHaveLength(1);
});

test('after a short look away the line stays, but has to show soon that it lives', async () => {
  const { box, open } = await world();
  const { line, ends, frames } = await open();
  vi.advanceTimersByTime(20_000);
  line.check?.(false);
  expect(ends.all).toEqual([]);
  vi.advanceTimersByTime(15_000);
  expect(ends.all).toHaveLength(1);

  const next = await open();
  next.line.check?.(false);
  await box.end.say(hello);
  await next.frames.count(1);
  vi.advanceTimersByTime(70_000);
  expect(next.ends.all).toEqual([]);
  expect(frames.all).toEqual([]);
});

test('a clock that is set back does not hide a dead line', async () => {
  const { box, open } = await world();
  const { ends } = await open();
  vi.setSystemTime(start - 3_600_000);
  vi.advanceTimersByTime(30_000);
  await vi.waitFor(() => {
    expect(waits(box)).toBe(1);
  });
  expect(ends.all).toEqual([]);
  vi.advanceTimersByTime(50_000);
  expect(ends.all).toHaveLength(1);
});

test('on a new network the line is made again at once', async () => {
  const { open } = await world();
  const { line, ends } = await open();
  line.check?.(true);
  expect(ends.all).toHaveLength(1);
});

test('in a hidden page what the box says makes the app speak', async () => {
  const { box, open } = await world();
  const { frames } = await open();
  // No timer has run.
  vi.setSystemTime(start + 25_000);
  await box.end.say(hello);
  await frames.count(1);
  await vi.waitFor(() => {
    expect(waits(box)).toBe(1);
  });
});

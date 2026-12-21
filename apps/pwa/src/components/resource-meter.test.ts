import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import ResourceMeter from './ResourceMeter.vue';

// The header's meter runs on the browser's own timers: unmounting it stops them, and a timer
// that still fires after the document is gone stops itself rather than throwing.

const store = {
  call: () => Promise.resolve({}),
  framesSeen: () => 0,
} as unknown as InstanceType<typeof ResourceMeter>['$props']['store'];

// Every interval the meter starts, and every one cleared.
const intervals = () => {
  const started = vi.spyOn(globalThis, 'setInterval');
  const cleared = vi.spyOn(globalThis, 'clearInterval');
  return {
    started: () => started.mock.results.map((r) => r.value as unknown),
    cleared: () => cleared.mock.calls.map(([id]) => id as unknown),
  };
};

// Runs `run` with no global document, as the test environment's teardown leaves the page.
const withoutDocument = (run: () => void): void => {
  const page = Object.getOwnPropertyDescriptor(globalThis, 'document') ?? {};
  Reflect.deleteProperty(globalThis, 'document');
  try {
    run();
  } finally {
    Object.defineProperty(globalThis, 'document', page);
  }
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test('unmounting the meter clears its timers', () => {
  const timers = intervals();
  const wrapper = mount(ResourceMeter, { props: { store } });
  // The sampler's tick and the minute's send.
  expect(timers.started()).toHaveLength(2);
  expect(timers.cleared()).toEqual([]);
  wrapper.unmount();
  expect(new Set(timers.cleared())).toEqual(new Set(timers.started()));
});

test('a timer that fires with no document stops itself', () => {
  const timers = intervals();
  const wrapper = mount(ResourceMeter, { props: { store } });
  withoutDocument(() => {
    expect(typeof document).toBe('undefined');
    expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
  });
  expect(new Set(timers.cleared())).toEqual(new Set(timers.started()));
  wrapper.unmount();
});

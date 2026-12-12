import { afterEach, expect, test } from 'vitest';

import { wakeOnReturn } from './wake-on-return.ts';

const page = { state: 'visible' };

Object.defineProperty(document, 'visibilityState', {
  configurable: true,
  get: () => page.state,
});

afterEach(() => {
  page.state = 'visible';
});

// happy-dom's PageTransitionEvent ignores `persisted` in its init.
const shown = (persisted: boolean): Event => {
  const event = new Event('pageshow');
  Object.defineProperty(event, 'persisted', { value: persisted });
  return event;
};

const counter = () => {
  const c = { woke: 0, wake: (): void => {} };
  c.wake = () => {
    c.woke += 1;
  };
  return c;
};

test('wakes when the page comes back to view, is restored from the cache, or goes online', () => {
  const c = counter();
  const stop = wakeOnReturn(c.wake);
  page.state = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  expect(c.woke).toBe(0);
  page.state = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(shown(false));
  expect(c.woke).toBe(1);
  window.dispatchEvent(shown(true));
  window.dispatchEvent(new Event('online'));
  expect(c.woke).toBe(3);
  stop();
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(shown(true));
  window.dispatchEvent(new Event('online'));
  expect(c.woke).toBe(3);
});

test('going offline is no wake', () => {
  const c = counter();
  const stop = wakeOnReturn(c.wake);
  window.dispatchEvent(new Event('offline'));
  expect(c.woke).toBe(0);
  stop();
});

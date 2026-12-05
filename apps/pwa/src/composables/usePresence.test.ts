import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

import type { ConnectionStatus } from '../client/create-connection.ts';
import { usePresence } from './usePresence.ts';

// ADR 0049: the box hears which session this page shows while the operator is at it (visible,
// focused, input in the last two minutes), null otherwise, again on reconnect, and every 30
// seconds while one is shown.

const page = { state: 'visible', focused: true };

beforeEach(() => {
  vi.useFakeTimers();
  page.state = 'visible';
  page.focused = true;
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => page.state,
  });
  vi.spyOn(document, 'hasFocus').mockImplementation(() => page.focused);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const setup = () => {
  const status = ref<ConnectionStatus>('connected');
  const session = ref<string | null>('s1');
  const sent: (string | null)[] = [];
  const scope = effectScope();
  scope.run(() => {
    usePresence({
      status: () => status.value,
      session: () => session.value,
      send: (s) => {
        sent.push(s);
      },
    });
  });
  return { status, session, sent, scope };
};

test('tells the box the shown session on each change, and null when hidden', async () => {
  const { session, sent, scope } = setup();
  session.value = 's2';
  await nextTick();
  page.state = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  await nextTick();
  page.state = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await nextTick();
  session.value = null;
  await nextTick();
  expect(sent).toEqual(['s1', 's2', null, 's2', null]);
  scope.stop();
});

test('says nothing offline, tells again when the link comes up, and refreshes while shown', async () => {
  const { status, session, sent, scope } = setup();
  status.value = 'connecting';
  await nextTick();
  session.value = 's2';
  await nextTick();
  status.value = 'connected';
  await nextTick();
  vi.advanceTimersByTime(30_000);
  session.value = null;
  await nextTick();
  vi.advanceTimersByTime(30_000);
  expect(sent).toEqual(['s1', 's2', 's2', null]);
  scope.stop();
  expect(vi.getTimerCount()).toBe(0);
});

test('a window that loses focus says null, and says the session again when focus comes back', async () => {
  const { sent, scope } = setup();
  page.focused = false;
  window.dispatchEvent(new Event('blur'));
  await nextTick();
  page.focused = true;
  window.dispatchEvent(new Event('focus'));
  await nextTick();
  expect(sent).toEqual(['s1', null, 's1']);
  scope.stop();
});

test('two minutes with no input lapses to null at the tick, and input brings the session back', async () => {
  const { sent, scope } = setup();
  vi.advanceTimersByTime(90_000);
  window.dispatchEvent(new Event('keydown'));
  vi.advanceTimersByTime(90_000);
  await nextTick();
  // Input at 90 s keeps it through the ticks to 180; the one at 210 finds it idle.
  expect(sent).toEqual(Array.from({ length: 7 }, () => 's1'));
  vi.advanceTimersByTime(60_000);
  await nextTick();
  expect(sent.at(-1)).toBeNull();
  window.dispatchEvent(new Event('pointerdown'));
  await nextTick();
  expect(sent.at(-1)).toBe('s1');
  scope.stop();
});

test('bringing the page back to view counts as input, so an idle spell ends there', async () => {
  const { sent, scope } = setup();
  page.state = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(180_000);
  await nextTick();
  expect(sent).toEqual(['s1', null]);
  page.state = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await nextTick();
  expect(sent).toEqual(['s1', null, 's1']);
  vi.advanceTimersByTime(90_000);
  window.dispatchEvent(new Event('pageshow'));
  vi.advanceTimersByTime(90_000);
  await nextTick();
  expect(sent.at(-1)).toBe('s1');
  scope.stop();
});

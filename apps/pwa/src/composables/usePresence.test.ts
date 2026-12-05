import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

import type { ConnectionStatus } from '../client/create-connection.ts';
import { usePresence } from './usePresence.ts';

// ADR 0049: the box hears which session this page shows, null when hidden, again on reconnect,
// and every 30 seconds while one is shown.

const page = { state: 'visible' };

beforeEach(() => {
  vi.useFakeTimers();
  page.state = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => page.state,
  });
});

afterEach(() => {
  vi.useRealTimers();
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

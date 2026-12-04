import { effectScope } from 'vue';
import { afterEach, expect, test, vi } from 'vitest';

import { usePhone } from './usePhone.ts';

// A phone is under 48rem (768px), read live; a runtime without matchMedia is one.

afterEach(() => {
  vi.restoreAllMocks();
});

test('asks for the 48rem line and follows a resize across it', () => {
  const listeners: ((event: MediaQueryListEvent) => void)[] = [];
  const media = {
    matches: true,
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.push(listener);
    },
    removeEventListener: () => {},
  };
  const spy = vi.spyOn(window, 'matchMedia').mockReturnValue(media as unknown as MediaQueryList);
  const scope = effectScope();
  const phone = scope.run(() => usePhone());
  expect(spy).toHaveBeenCalledWith('(min-width: 48rem)');
  expect(phone?.value).toBe(false);
  expect(listeners).toHaveLength(1);
  listeners[0]?.({ matches: false } as MediaQueryListEvent);
  expect(phone?.value).toBe(true);
  scope.stop();
});

test('a runtime without matchMedia is a phone', () => {
  const original = window.matchMedia;
  Reflect.deleteProperty(window, 'matchMedia');
  const scope = effectScope();
  expect(scope.run(() => usePhone())?.value).toBe(true);
  scope.stop();
  window.matchMedia = original;
});

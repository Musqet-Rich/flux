import { afterEach, expect, test, vi } from 'vitest';

import { browserStorage } from './browser-storage.ts';

// A browser that refuses `localStorage` reads as nothing chosen and drops each write, never
// throwing into the app; one that works keeps what is written.

const refuse = (): never => {
  throw new DOMException('denied', 'SecurityError');
};

const memory = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a refused storage reads nothing and drops writes without throwing', () => {
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
  expect(browserStorage.getItem('flux.x')).toBeNull();
  expect(() => {
    browserStorage.setItem('flux.x', '1');
  }).not.toThrow();
});

test('a working storage keeps what is written', () => {
  vi.stubGlobal('localStorage', memory());
  browserStorage.setItem('flux.x', '1');
  expect(browserStorage.getItem('flux.x')).toBe('1');
});

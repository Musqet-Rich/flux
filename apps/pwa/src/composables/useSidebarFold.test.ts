import { expect, test } from 'vitest';

import type { SyncStorage } from '../appearance/appearance.ts';
import { useSidebarFold } from './useSidebarFold.ts';

// The sidebar's fold, this device's own: read once, written on every change, and anything but
// a stored `true` is open.

const memory = (seed: Record<string, string> = {}): SyncStorage & { map: Map<string, string> } => {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
};

test('starts open, and keeps each change', () => {
  const storage = memory();
  const folded = useSidebarFold(storage);
  expect(folded.value).toBe(false);
  folded.value = true;
  expect(storage.map.get('flux.sidebarFolded')).toBe('true');
  folded.value = false;
  expect(storage.map.get('flux.sidebarFolded')).toBe('false');
});

test('reads a stored fold, and nothing else counts as one', () => {
  expect(useSidebarFold(memory({ 'flux.sidebarFolded': 'true' })).value).toBe(true);
  expect(useSidebarFold(memory({ 'flux.sidebarFolded': 'yes' })).value).toBe(false);
});

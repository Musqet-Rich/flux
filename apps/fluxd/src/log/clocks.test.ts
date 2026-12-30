// @full-writes
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

const [me, other] = [logs.boxId('me'), logs.boxId('other')];

let world: LogWorld;
beforeEach(() => {
  world = logs.world();
});
afterEach(() => {
  world.close();
});

test('a time from a box never met is taken as written', () => {
  expect(world.open().toOurs(other, 77)).toBe(77);
});

test('a time another box wrote is corrected by the difference when last met, also after a start', () => {
  const store = world.open({ now: () => 10_000 });
  store.met(other, 13_000);
  expect(store.toOurs(other, 53_000)).toBe(50_000);
  store.met(other, 6000);
  expect(store.toOurs(other, 50_000)).toBe(54_000);
  store.close();
  expect(world.open({ version: '3.0.1' }).toOurs(other, 50_000)).toBe(54_000);
});

test('less than a second from what it was before is not taken for a difference', () => {
  const store = world.open({ now: () => 10_000 });
  store.met(other, 10_999);
  expect(store.toOurs(other, 5000)).toBe(5000);
  store.met(other, 11_000);
  expect(store.toOurs(other, 5000)).toBe(4000);
  // However slowly it goes away from there.
  store.met(other, 11_900);
  expect(store.toOurs(other, 5000)).toBe(4000);
  store.met(other, 12_000);
  expect(store.toOurs(other, 5000)).toBe(3000);
});

test('its own times are never corrected', () => {
  const store = world.open({ now: () => 1000 });
  store.met(me, 90_000);
  expect(store.toOurs(me, 5000)).toBe(5000);
});

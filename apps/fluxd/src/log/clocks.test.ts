import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogWorld } from './test/logs.ts';
import { logs } from './test/logs.ts';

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
  const store = world.open({ now: () => 1000 });
  store.met(other, 1300);
  expect(store.toOurs(other, 5300)).toBe(5000);
  store.met(other, 600);
  expect(store.toOurs(other, 5000)).toBe(5400);
  store.close();
  expect(world.open({ version: '3.0.1' }).toOurs(other, 5000)).toBe(5400);
});

test('its own times are never corrected', () => {
  const store = world.open({ now: () => 1000 });
  store.met(me, 9000);
  expect(store.toOurs(me, 5000)).toBe(5000);
});

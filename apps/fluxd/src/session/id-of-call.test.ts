import { expect, test } from 'vitest';

import { idOfCall } from './id-of-call.ts';

test('the same parts give the same uuid, and others another', () => {
  const id = idOfCall('session', 'turn', 'call');
  expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-8[\da-f]{3}-[\da-f]{12}$/u);
  expect(idOfCall('session', 'turn', 'call')).toBe(id);
  const others = [idOfCall('session', 'turn', 'other'), idOfCall('session', 'turnc', 'all')];
  expect(new Set([id, ...others]).size).toBe(3);
});

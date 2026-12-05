import { expect, test } from 'vitest';

import { createPresence } from './create-presence.ts';

// ADR 0049: a session is being viewed while any connection's fresh report names it.

test('a session is viewed while any connection shows it, until it moves, hides or goes', () => {
  const presence = createPresence(() => 0);
  const phone = {};
  const laptop = {};
  presence.set(phone, 's1');
  presence.set(laptop, 's1');
  expect(presence.viewing('s1')).toBe(true);
  expect(presence.viewing('s2')).toBe(false);
  presence.set(phone, 's2');
  presence.set(laptop, null);
  expect([presence.viewing('s1'), presence.viewing('s2')]).toEqual([false, true]);
  presence.gone(phone);
  expect(presence.viewing('s2')).toBe(false);
});

test('a report lapses 90 seconds after it was last sent', () => {
  const clock = { now: 0 };
  const presence = createPresence(() => clock.now);
  const tab = {};
  presence.set(tab, 's1');
  clock.now = 60_000;
  presence.set(tab, 's1');
  clock.now = 150_000;
  expect(presence.viewing('s1')).toBe(true);
  clock.now = 150_001;
  expect(presence.viewing('s1')).toBe(false);
});

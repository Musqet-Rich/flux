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

// ADR 0060 § 5: `visible: true` marks the app in the foreground; a hidden report leaves the mark.
test('the last foreground report is kept, whichever session it shows', () => {
  const clock = { now: 5 };
  const presence = createPresence(() => clock.now);
  const tab = {};
  presence.set(tab, 's1');
  expect(presence.foregroundAt()).toBeNull();
  presence.set(tab, null, true);
  clock.now = 8;
  presence.set(tab, 's1');
  clock.now = 9;
  presence.set(tab, null, false);
  expect(presence.foregroundAt()).toBe(5);
});

test('each session a device names is seen, so its waiting pushes go (ADR 0060 § 2.5)', () => {
  const seen: string[] = [];
  const presence = createPresence(
    () => 0,
    (session) => {
      seen.push(session);
    },
  );
  presence.set({}, 's1', true);
  presence.set({}, null, false);
  presence.set({}, 's2');
  expect(seen).toEqual(['s1', 's2']);
});

import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// A child's storm across a daemon restart (ADR 0042 §§ 11–12), through a fresh delivery over the
// same database: its counts are rebuilt from the inbox, and a storm still on stays on for the
// rest of its hour without a second note.

const minute = 60_000;

const same = (h: DeliveryHarness, ids: string[]): void => {
  for (const id of ids) h.add({ id, kind: 'blocked', text: 'same thing' });
};

const notes = (h: DeliveryHarness) => h.entries().filter((e) => e.kind === 'note');

test('two identical entries before a restart and one after trip the storm', () => {
  const h = deliveryHarness();
  same(h, ['e1', 'e2']);
  const r = h.restart();
  same(r, ['e3']);
  expect([r.pushes, notes(r).length]).toEqual([[], 1]);
});

test('a storm on before a restart keeps demoting until its hour ends, with no second push', () => {
  const h = deliveryHarness();
  same(h, ['e1', 'e2', 'e3']);
  h.advance(20 * minute);
  const r = h.restart();
  r.add({ id: 'e4', kind: 'done', text: 'finished' });
  expect(r.entries().find((e) => e.id === 'e4')?.waking).toBe(false);
  r.advance(39 * minute);
  r.add({ id: 'e6', kind: 'done', text: 'finished again' });
  expect(r.entries().find((e) => e.id === 'e6')?.waking).toBe(false);
  r.advance(2 * minute);
  r.add({ id: 'e7', kind: 'done', text: 'after the hour' });
  expect(r.entries().find((e) => e.id === 'e7')?.waking).toBe(true);
  expect(r.pushes).toEqual([]);
  expect(notes(r)).toHaveLength(1);
});

test('a storm on before a restart flushes what it demoted when its hour ends', () => {
  const h = deliveryHarness();
  same(h, ['e1', 'e2', 'e3']);
  h.advance(20 * minute);
  const r = h.restart();
  r.advance(40 * minute);
  r.advance(5000);
  expect(r.sent).toHaveLength(1);
  expect(r.sent[0]).toContain('e3');
});

test('a storm on at the start rebuilds no counts, so one more identical entry after it doesn’t re-trip', () => {
  const h = deliveryHarness();
  same(h, ['e1', 'e2', 'e3']);
  h.advance(20 * minute);
  const r = h.restart();
  r.advance(41 * minute);
  same(r, ['e4']);
  expect(r.pushes).toEqual([]);
  expect(notes(r)).toHaveLength(1);
});

test('a backlog delivered in one wake before a restart still counts once after it', () => {
  const h = deliveryHarness();
  for (let i = 0; i < 25; i += 1) h.add({ id: `d${String(i)}`, text: `step ${String(i)}` });
  h.advance(5000);
  h.turn();
  const r = h.restart();
  r.advance(2 * minute);
  r.add({ id: 'next', text: 'one more' });
  r.advance(5000);
  r.turn();
  r.add({ id: 'q', kind: 'needs', text: 'which base?' });
  expect([r.states()['next'], notes(r)]).toEqual(['delivered', []]);
  expect(r.entries().find((e) => e.id === 'q')?.waking).toBe(true);
});

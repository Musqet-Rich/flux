import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// A child looping or flailing (ADR 0042 § 11): 3 identical entries in a row, or over 20 waking
// entries delivered in an hour. For an hour its asks go to the phone and its other waking entries
// drop to digest, flushing when the window ends. The storm is its manager's to know, by a note:
// it pushes nothing (ADR 0063 § 8).

const minute = 60_000;

const looping = (): DeliveryHarness => {
  const h = deliveryHarness();
  for (const id of ['e1', 'e2', 'e3']) h.add({ id, kind: 'blocked', text: 'same thing' });
  return h;
};

const routed = (h: DeliveryHarness, session: string): unknown =>
  h.log
    .read(session, 0)
    .events.filter((e) => e.type === 'routed' || e.type === 'escalated')
    .map((e) => [e.type, e.payload]);

const notes = (h: DeliveryHarness) => h.entries().filter((e) => e.kind === 'note');

test('3 identical entries in a row demote the child’s waking entries, with a note and no push', () => {
  const h = looping();
  expect(h.entries().find((e) => e.id === 'e3')).toMatchObject({ state: 'queued', waking: false });
  expect(notes(h)).toMatchObject([{ manager: 'm', child: 'c', waking: false }]);
  expect(notes(h)[0]?.text).toContain('"Captain" looks stuck in a loop (3 identical entries');
  expect(h.pushes).toEqual([]);
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
});

test('entries that differ, or notes between them, do not trip it', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1', kind: 'blocked', text: 'same thing' });
  h.add({ id: 'e2', kind: 'blocked', text: 'same thing' });
  h.add({ id: 'n1', kind: 'context-high', waking: false });
  h.add({ id: 'e3', kind: 'blocked', text: 'another thing' });
  h.add({ id: 'e4', kind: 'done', text: 'another thing' });
  expect(h.pushes).toEqual([]);
});

test('a monitor’s same quiet info each tick, bound for the digest, does not trip it', () => {
  const h = deliveryHarness();
  for (const id of ['q1', 'q2', 'q3', 'q4']) {
    h.add({
      id,
      kind: 'info',
      text: 'status: no change / needs: none / next: next tick',
      waking: false,
    });
  }
  // Waking ones after them are counted from the first.
  h.add({ id: 'e1', kind: 'blocked', text: 'same thing' });
  h.add({ id: 'e2', kind: 'blocked', text: 'same thing' });
  expect(h.pushes).toEqual([]);
  expect(notes(h)).toEqual([]);
  h.add({ id: 'e3', kind: 'blocked', text: 'same thing' });
  expect(notes(h)).toHaveLength(1);
});

test('in a storm the child’s asks go straight to the phone and its reports stay digest', () => {
  const h = looping();
  h.add({ id: 'a1', kind: 'ask', askId: 'ask1', text: 'which way?' });
  h.add({ id: 'e4', kind: 'done', text: 'finished' });
  expect(h.states()).toMatchObject({ a1: 'escalated', e4: 'queued' });
  h.advance(60_000);
  expect(h.pushes.at(-1)).toEqual({ session: 'c', type: 'ask', summary: 'which way?' });
  expect(routed(h, 'c')).toContainEqual([
    'escalated',
    { reason: 'storm', entryId: 'a1', target: 'm' },
  ]);
  expect(h.entries().find((e) => e.id === 'e4')?.waking).toBe(false);
});

test('when the window ends the demoted entries flush as a wake', () => {
  const h = looping();
  h.advance(59 * minute);
  expect(h.sent).toEqual([]);
  h.advance(minute);
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  expect(h.sent[0]?.split('\n')[0]).toBe('[flux wake] 2 entries; context unknown');
});

test('over 20 waking entries delivered in an hour is a storm too', () => {
  const h = deliveryHarness();
  for (let i = 0; i < 21; i += 1) {
    h.add({ id: `d${String(i)}`, text: `step ${String(i)}` });
    h.advance(2 * minute);
    h.turn();
  }
  expect(notes(h).map((e) => e.text)).toEqual([expect.stringContaining('over 20 waking entries')]);
  expect(h.pushes).toEqual([]);
  h.add({ id: 'next', text: 'step 21' });
  expect(h.entries().find((e) => e.id === 'next')?.waking).toBe(false);
});

// ADR 0063 § 8's needs gone up a chain are the daemon's, about a managed manager: no storm counts,
// starts on or demotes one.
test('3 identical `paused` entries in a row do not trip it', () => {
  const h = deliveryHarness();
  for (const id of ['p1', 'p2', 'p3']) h.add({ id, kind: 'paused', text: 'paused: same words' });
  expect(notes(h)).toEqual([]);
  expect(h.entries().every((e) => e.waking)).toBe(true);
});

test('a storm on the child leaves its queued `stuck` and `paused` entries waking', () => {
  const h = looping();
  h.add({ id: 's1', kind: 'stuck', text: 'a wake it has not taken' });
  h.add({ id: 'p1', kind: 'paused', text: 'paused: over 24 wakes' });
  h.add({ id: 'e4', kind: 'done', text: 'finished' });
  const waking = Object.fromEntries(h.entries().map((e) => [e.id, e.waking]));
  expect(waking).toMatchObject({ s1: true, p1: true, e4: false });
});

test('`stuck` entries delivered do not count towards the 20 in an hour', () => {
  const h = deliveryHarness();
  for (let i = 0; i < 21; i += 1) {
    h.add({ id: `s${String(i)}`, kind: 'stuck', text: `wake ${String(i)}` });
    h.advance(2 * minute);
    h.turn();
  }
  expect(notes(h)).toEqual([]);
});

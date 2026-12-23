import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import { restartPause } from './restart-pause.ts';

// § 10's escalation (ADR 0042), create-escalation.ts: time held by a rate limit, the one
// `rate_limited` push per hold, and the fold that keeps escalations to one push a minute.

const minute = 60_000;

const escalations = (h: DeliveryHarness, session: string): unknown[] =>
  h.log
    .read(session, 0)
    .events.filter((e) => e.type === 'escalated')
    .map((e) => e.payload);

const limited = (h: DeliveryHarness, utilisation: number, resetsInMinutes: number): void => {
  const resetsAt = new Date(h.now() + resetsInMinutes * minute).toISOString();
  h.append('c', 'rate_limit', { windows: [{ name: '5h', utilisation, resetsAt }] });
};

const sweeps = (h: DeliveryHarness, n: number): void => {
  for (let i = 0; i < n; i += 1) h.advance(30_000);
};

test('time held by a rate limit does not count, and a long hold pushes once', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  limited(h, 1, 70);
  h.advance(11 * minute);
  expect(escalations(h, 'm')).toEqual([{ reason: 'rate_limited', target: 'm' }]);
  sweeps(h, 100);
  expect(h.pushes).toEqual([
    { session: 'm', type: 'notify', summary: '"m" held by a usage limit; 1 waiting' },
  ]);
  limited(h, 0.5, 70);
  h.manager.state = 'running';
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('a stretch that is both a rate limit and a turn comes off once', () => {
  const h = deliveryHarness();
  h.manager.unconsumed = true;
  h.add({ id: 'e1' });
  h.append('m', 'session.state', { state: 'running' });
  limited(h, 1, 40);
  h.advance(40 * minute);
  h.append('m', 'session.state', { state: 'idle' });
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('one hold on a harness pushes once, naming every manager it holds', () => {
  const h = deliveryHarness();
  h.sessions.create({ ...h.sessions.get('m'), session: 'm2', title: 'm2' });
  h.add({ id: 'e1' });
  h.add({ id: 'e2', manager: 'm2' });
  limited(h, 1, 30);
  h.advance(10 * minute);
  expect([escalations(h, 'm').length, escalations(h, 'm2').length]).toEqual([1, 1]);
  expect(h.pushes).toEqual([
    { session: 'm', type: 'notify', summary: '"m", "m2" held by a usage limit; 2 waiting' },
  ]);
});

test('escalations within a minute of a push fold into one follow-up', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.add({ id: 'e1', text: 'one' });
  h.add({ id: 'e2', kind: 'write.dropped', text: 'two' });
  h.add({ id: 'e3', kind: 'stuck', text: 'three?' });
  h.advance(30 * minute);
  expect(h.pushes.map((p) => p.summary)).toEqual(['one']);
  h.advance(minute);
  expect(h.pushes.at(-1)).toEqual({
    session: 'c',
    type: 'notify',
    summary: '2 more for you: two; three?',
  });
});

test('no rate_limited push while § 12’s deliveries pause is set', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  restartPause(h.db).pause(new Date(h.now()));
  limited(h, 1, 70);
  h.advance(11 * minute);
  expect(escalations(h, 'm')).toEqual([]);
  expect(h.pushes).toEqual([]);
});

// A `rate_limited` push is "needs you" (ADR 0060 § 1), so only `notifyOnAsk` lets it through.
test('with notifyOnAsk off a long hold logs its row but pushes nothing', () => {
  const h = deliveryHarness();
  Object.assign(h.flux, { notifyOnAsk: false, notifyOnIdle: true, notifyOnDone: true });
  h.add({ id: 'e1' });
  limited(h, 1, 70);
  h.advance(11 * minute);
  expect([escalations(h, 'm'), h.pushes]).toEqual([[{ reason: 'rate_limited', target: 'm' }], []]);
});

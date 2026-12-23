import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';

// Delivery (ADR 0042 § 7): when a manager is woken, what the wake carries, and how its turn
// settles the entries it carried.

const minute = 60_000;

test('with the chain gate closed nothing is delivered', () => {
  const h = deliveryHarness(false);
  h.add({ id: 'e1' });
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
  expect(h.states()).toEqual({ e1: 'queued' });
});

test('with routing switched off nothing queued is delivered', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.routing.on = false;
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
});

test('the first waking entry waits 5 seconds, so a burst lands together', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(4000);
  h.add({ id: 'e2', kind: 'stuck' });
  h.add({ id: 'e3', child: 'c', kind: 'note', waking: false });
  expect(h.sent).toEqual([]);
  h.advance(1000);
  expect(h.sent).toHaveLength(1);
  expect(h.sent[0]?.split('\n')[0]).toBe('[flux wake] 3 entries; context unknown');
  expect(h.states()).toEqual({ e1: 'in_flight', e2: 'in_flight', e3: 'in_flight' });
});

test('digest entries alone never wake the manager', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1', waking: false });
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
});

test('the wake row comes before its text, and lists what the entries superseded', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1', kind: 'info', waking: false });
  h.add({ id: 'e2', kind: 'done' });
  h.advance(5000);
  const rows = h.log.read('m', 0).events.map((e) => [e.type, e.payload]);
  expect(rows).toEqual([
    ['wake', { entries: ['e2'], superseded: ['e1'] }],
    ['msg.user', { text: h.sent[0] }],
  ]);
});

test('a need reported before routine progress reaches a busy manager with its reply, after a restart too', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  const report = (id: string, kind: string, waking: boolean): void => {
    const { seq } = h.append('c', 'msg.assistant', { text: `the reply of ${id}` });
    h.add({ id, kind, waking, text: `the text of ${id}`, replySeq: seq });
  };
  report('q1', 'needs', true);
  report('i1', 'info', false);
  report('i2', 'info', false);
  report('b1', 'blocked', true);
  h.advance(minute);
  expect(h.sent).toEqual([]);
  const after = h.restart();
  after.delivery.look();
  after.advance(5000);
  expect(after.sent).toHaveLength(1);
  const [, ...lines] = String(after.sent[0]).split('\n');
  expect(lines.map((l) => l.trim())).toEqual([
    '[flux] q1 c "Builder" needs: the text of q1',
    'the reply of q1',
    expect.stringMatching(/^\[flux\] b1 c "Builder" blocked: the text of b1 \(was: info /u),
    'the reply of b1',
  ]);
});

test('a turn that ends cleanly delivers; deliveries are 2 minutes apart', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn();
  expect(h.states()).toEqual({ e1: 'delivered' });
  h.add({ id: 'e2', kind: 'blocked' });
  h.advance(minute);
  expect(h.sent).toHaveLength(1);
  h.advance(minute);
  expect(h.sent).toHaveLength(2);
});

test.each([
  ['an errored turn', { error: true }],
  ["pi's error stop", { stopReason: 'error' }],
])('%s sends the entries back with a failure', (_, ended) => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn(ended);
  expect(h.entries()).toMatchObject([{ id: 'e1', state: 'queued', failures: 1 }]);
});

test('a crash before or during the wake turn sends the entries back', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'session.state', { state: 'ended', reason: 'agent exited with 1' });
  // Back with a failure; the root manager, now `down` with nobody above, then sends it on to the
  // phone (manager-down.test.ts).
  expect(h.entries()[0]).toMatchObject({ id: 'e1', state: 'escalated', failures: 1 });
});

test('an operator interrupt counts digest as delivered and sends waking entries back', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.add({ id: 'e2', kind: 'note', waking: false });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.delivery.interrupted('m');
  h.append('m', 'session.state', { state: 'ended', reason: 'agent killed' });
  expect(h.entries()).toMatchObject([
    { id: 'e1', state: 'queued', failures: 0 },
    { id: 'e2', state: 'delivered' },
  ]);
});

test('a self compaction ahead of the wake is not the turn it is bound to', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['self'] });
  h.append('m', 'turn.ended', {});
  expect(h.states()).toEqual({ e1: 'in_flight' });
  h.turn();
  expect(h.states()).toEqual({ e1: 'delivered' });
});

test('a busy manager is woken once idle, with nothing unconsumed', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.add({ id: 'e1' });
  h.advance(minute);
  expect(h.sent).toEqual([]);
  h.manager.state = 'idle';
  h.manager.unconsumed = true;
  h.append('m', 'session.state', { state: 'idle' });
  h.advance(0);
  expect(h.sent).toEqual([]);
  h.manager.unconsumed = false;
  h.append('m', 'session.state', { state: 'idle' });
  h.advance(0);
  expect(h.sent).toHaveLength(1);
});

test('an operator turn on the manager counts as a delivery, from its end', () => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  h.append('m', 'turn.started', { provenance: ['operator'] });
  h.add({ id: 'e1' });
  h.advance(5 * minute);
  h.append('m', 'turn.ended', {});
  h.manager.state = 'idle';
  h.append('m', 'session.state', { state: 'idle' });
  h.advance(minute);
  expect(h.sent).toEqual([]);
  h.advance(minute);
  expect(h.sent).toHaveLength(1);
});

test('a harness at its rate limit holds the wake until the window resets', () => {
  const h = deliveryHarness();
  const resetsAt = new Date(Date.UTC(2026, 11, 4, 10, 30)).toISOString();
  h.append('c', 'rate_limit', { windows: [{ name: '5h', utilisation: 1, resetsAt }] });
  h.add({ id: 'e1' });
  h.advance(29 * minute);
  expect(h.sent).toEqual([]);
  h.advance(minute);
  expect(h.sent).toHaveLength(1);
});

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

test('a gate shut only by an unconsumed write is rechecked once the binder may forget it', () => {
  const h = deliveryHarness();
  h.manager.unconsumed = true;
  h.add({ id: 'e1' });
  h.advance(5000);
  h.manager.unconsumed = false;
  h.advance(35_000);
  expect(h.sent).toHaveLength(1);
});

test('an interrupted wake waits 2 minutes before waking again', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.advance(3 * minute);
  h.delivery.interrupted('m');
  h.append('m', 'session.state', { state: 'ended', reason: 'agent killed' });
  h.advance(10_000);
  expect(h.sent).toHaveLength(1);
  h.advance(2 * minute);
  expect(h.sent).toHaveLength(2);
});

test('an interrupt before the wake turn starts does not mark it', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.delivery.interrupted('m');
  h.turn();
  expect(h.states()).toEqual({ e1: 'delivered' });
});

test('an operator write folded into the wake turn counts for pacing', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.delivery.operatorWrote('m');
  h.advance(3 * minute);
  h.turn();
  h.add({ id: 'e2', kind: 'blocked' });
  h.advance(minute);
  expect(h.sent).toHaveLength(1);
  h.advance(minute);
  expect(h.sent).toHaveLength(2);
});

test('a refused wake goes back to the inbox with no failure', async () => {
  const h = deliveryHarness();
  h.manager.refuse = 'conflict';
  h.add({ id: 'e1' });
  h.advance(5000);
  await flush();
  expect(h.entries()).toMatchObject([{ id: 'e1', state: 'queued', failures: 0 }]);
});

test('a wake refused after the daemon stopped writes nothing', async () => {
  const h = deliveryHarness();
  h.manager.refuse = 'conflict';
  h.add({ id: 'e1' });
  h.advance(5000);
  h.delivery.stop();
  await flush();
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test('a far-off rate-limit reset never asks a timer for more than it can wait', () => {
  const h = deliveryHarness();
  const resetsAt = new Date(Date.UTC(2027, 1, 4)).toISOString();
  h.append('c', 'rate_limit', { windows: [{ name: '7d', utilisation: 1, resetsAt }] });
  h.add({ id: 'e1' });
  expect(Math.max(...h.delays)).toBeLessThanOrEqual(2 ** 31 - 1);
});

test('a wake that fails to send for any other reason counts a failure', async () => {
  const h = deliveryHarness();
  h.manager.refuse = 'broken';
  h.add({ id: 'e1' });
  h.advance(5000);
  await flush();
  expect(h.entries()).toMatchObject([{ state: 'queued', failures: 1 }]);
});

test('a refused wake gives back its pacing slot', async () => {
  const h = deliveryHarness();
  h.manager.refuse = 'conflict';
  h.add({ id: 'e1' });
  h.advance(5000);
  await flush();
  h.manager.refuse = null;
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
});

test('a held wake dropped after the operator interrupts counts no failure', async () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  await flush();
  h.delivery.interrupted('m');
  const [user] = h.log.read('m', 1, 1).events;
  h.append('m', 'write.dropped', { seq: user?.seq, by: 'operator', reason: 'interrupted' });
  expect(h.entries()).toMatchObject([{ state: 'queued', failures: 0 }]);
});

test('a wake turn in flight when routing goes off still settles, and wakes resume after', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.routing.on = false;
  h.turn();
  expect(h.states()).toEqual({ e1: 'delivered' });
  h.routing.on = true;
  h.add({ id: 'e2', kind: 'blocked' });
  h.advance(2 * minute);
  expect(h.sent).toHaveLength(2);
});

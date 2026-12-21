import type { RpcMethods } from '@flux/protocol';
import { effectScope, nextTick } from 'vue';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import { meterClock } from '../../test/meter-clock.ts';
import { meterThresholds } from '../meter/meter-thresholds.ts';
import { sampler } from '../meter/sampler.ts';
import { useResourceMeter } from './useResourceMeter.ts';

type Sample = RpcMethods['pwa.sample']['params'];

const rig = (fail = false) => {
  const clock = meterClock();
  const sent: Sample[] = [];
  const store = {
    framesSeen: () => clock.page.frames,
    call: (_method: 'pwa.sample', params: Sample) => {
      sent.push(params);
      return fail ? Promise.reject(new Error('offline')) : Promise.resolve({});
    },
  } as unknown as Parameters<typeof useResourceMeter>[0];
  const map = new Map<string, string>();
  const thresholds = meterThresholds.create({
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  });
  const scope = effectScope();
  const meter = scope.run(() => useResourceMeter(store, clock.deps, thresholds));
  if (meter === undefined) throw new Error('no meter');
  return { clock, sent, thresholds, scope, meter };
};

test('the meter turns amber, then red, and sends a sample on each change', async () => {
  const { clock, sent, meter } = rig();
  clock.advance(sampler.windowMs);
  await nextTick();
  expect(meter.level.value).toBe('ok');
  expect(sent).toEqual([]);
  clock.page.messages = 600;
  clock.advance(sampler.windowMs);
  await nextTick();
  expect(meter.level.value).toBe('amber');
  clock.page.domNodes = 50_000;
  clock.advance(sampler.windowMs);
  await nextTick();
  expect(meter.level.value).toBe('red');
  // Red came 2 s after amber, inside the hold-off: it goes with the first reading after it.
  expect(sent.map((s) => [s.level, s.cause])).toEqual([['amber', 'change']]);
  clock.advance(8000);
  await nextTick();
  expect(sent.map((s) => [s.level, s.cause])).toEqual([
    ['amber', 'change'],
    ['red', 'change'],
  ]);
  expect(sent[1]).toMatchObject({ domNodes: 50_000, messages: 600, lagMs: 0 });
  expect(sent[1]).not.toHaveProperty('heapMb');
});

test('a page flickering on a mark sends at most one change per hold-off', async () => {
  const { clock, sent } = rig();
  const step = async (messages: number): Promise<void> => {
    clock.page.messages = messages;
    clock.advance(sampler.windowMs);
    await nextTick();
  };
  await [600, 0, 600, 0, 600, 0, 600, 0, 600, 0].reduce(
    (prior, messages) => prior.then(() => step(messages)),
    Promise.resolve(),
  );
  // 20 s of a colour flipping every 2 s: amber at once, then ok once the hold-off is over.
  expect(sent.map((s) => [s.level, s.cause])).toEqual([
    ['amber', 'change'],
    ['ok', 'change'],
  ]);
});

test('a change undone inside the hold-off sends nothing more', async () => {
  const { clock, sent } = rig();
  clock.page.messages = 600;
  clock.advance(sampler.windowMs);
  await nextTick();
  clock.page.messages = 2000;
  clock.advance(sampler.windowMs);
  await nextTick();
  clock.page.messages = 600;
  clock.advance(sampler.windowMs);
  await nextTick();
  clock.advance(sampler.windowMs * 5);
  await nextTick();
  expect(sent.map((s) => s.level)).toEqual(['amber']);
});

test('a sample goes every minute whatever the colour', async () => {
  const { clock, sent } = rig();
  clock.advance(60_000);
  await nextTick();
  expect(sent.map((s) => [s.level, s.cause])).toEqual([['ok', 'interval']]);
  clock.advance(60_000);
  expect(sent).toHaveLength(2);
});

test('a changed mark recolours the meter at once, with no reload', async () => {
  const { clock, sent, meter, thresholds } = rig();
  clock.page.messages = 40;
  clock.advance(sampler.windowMs);
  await nextTick();
  expect(meter.level.value).toBe('ok');
  expect(thresholds.set('messages', { amber: 10, red: 30 })).toBeNull();
  await nextTick();
  expect(meter.level.value).toBe('red');
  expect(sent.map((s) => s.cause)).toEqual(['change']);
});

test('a refused send is dropped and the meter keeps going', async () => {
  const { clock, sent, meter, scope } = rig(true);
  clock.page.messages = 2000;
  clock.advance(sampler.windowMs);
  await nextTick();
  expect(meter.level.value).toBe('red');
  expect(sent).toHaveLength(1);
  scope.stop();
  expect(clock.timers()).toBe(0);
});

// End to end over the real store: its frame count feeds the rate, and the sample reaches the box.
test('the store counts live frames and the box receives the sample', async () => {
  const box = await pairedStore([], { 'pwa.sample': () => ({}) });
  expect(box.store.framesSeen()).toBe(0);
  await box.relay.emit(box.event(1, 'session.state', { state: 'idle' }));
  await box.relay.emit(box.event(2, 'session.state', { state: 'running' }));
  // The count is off the reactive state, so wait on what the second event did. The session
  // starts idle, so only `running` proves the second event landed.
  await until(() => box.store.state.sessions[0]?.state === 'running');
  expect(box.store.framesSeen()).toBe(2);
  const clock = meterClock();
  const scope = effectScope();
  scope.run(() => useResourceMeter(box.store, clock.deps));
  clock.advance(60_000);
  await until(() => box.calls('pwa.sample').length === 1);
  expect(box.calls('pwa.sample')[0]).toMatchObject({ level: 'ok', cause: 'interval' });
  scope.stop();
  box.store.stop();
});

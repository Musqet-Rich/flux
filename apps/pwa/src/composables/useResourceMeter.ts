import type { MeterLevel } from '@flux/protocol';
import type { ComputedRef, ShallowRef } from 'vue';
import { computed, onScopeDispose, shallowRef, watch } from 'vue';

import type { MeterThresholds } from '../meter/meter-thresholds.ts';
import { meterThresholds } from '../meter/meter-thresholds.ts';
import type { Reading } from '../meter/meter-signals.ts';
import { meterSignals } from '../meter/meter-signals.ts';
import type { PageCounts, SamplerDeps } from '../meter/sampler.ts';
import { sampler } from '../meter/sampler.ts';
import type { Store } from '../store/create-store.ts';

// The PWA's resource meter (ADR 0063 § 15): samples the page (meter/sampler.ts), colours the
// latest reading against this device's marks (meter-thresholds.ts), and sends it to the box as
// `pwa.sample` every `sendMs` and on each change of colour, a marks change included. Change
// sends are at least `holdMs` apart, so a page sitting on a mark cannot flood the box's log: a
// change inside the hold-off waits for the first reading after it, and is sent then only if the
// colour still differs from the last one sent. Measure only: nothing here acts on what it
// sees. A send that fails (offline, or a daemon before the method, which answers `not_found`)
// is dropped; the meter still shows.

const sendMs = 60_000;
const holdMs = 10_000;

// `performance.memory` is Chromium's alone and not in the DOM types.
const heapBytes = (): number | undefined => {
  const memory: unknown = Reflect.get(performance, 'memory');
  if (typeof memory !== 'object' || memory === null) return undefined;
  const used: unknown = Reflect.get(memory, 'usedJSHeapSize');
  return typeof used === 'number' ? used : undefined;
};

const pageCounts = (store: Pick<Store, 'framesSeen'>): PageCounts => ({
  domNodes: document.querySelectorAll('*').length,
  // A timeline row carries its event's seq (EventItem.vue).
  messages: document.querySelectorAll('[data-seq]').length,
  frames: store.framesSeen(),
  heapBytes: heapBytes(),
});

// Scope disposal clears both timers; a tick that still finds no page (the document torn down
// under a live timer, as a test environment does) has nothing to measure and stops its timer.
const browserDeps = (store: Pick<Store, 'framesSeen'>): SamplerDeps => ({
  repeat: (ms, tick) => {
    const id = setInterval(() => {
      if (typeof document === 'undefined') clearInterval(id);
      else tick();
    }, ms);
    return () => {
      clearInterval(id);
    };
  },
  now: () => performance.now(),
  visible: () => document.visibilityState === 'visible',
  read: () => pageCounts(store),
});

export interface ResourceMeter {
  reading: ShallowRef<Reading | null>;
  level: ComputedRef<MeterLevel>;
}

export const useResourceMeter = (
  store: Pick<Store, 'call' | 'framesSeen'>,
  deps: SamplerDeps = browserDeps(store),
  thresholds: MeterThresholds = meterThresholds.shared,
): ResourceMeter => {
  const reading = shallowRef<Reading | null>(null);
  const level = computed(() =>
    reading.value === null ? 'ok' : meterSignals.worst(reading.value, thresholds.current.value),
  );
  const send = (cause: 'interval' | 'change'): void => {
    if (reading.value === null) return;
    void store
      .call('pwa.sample', { ...reading.value, level: level.value, cause })
      .catch(() => null);
  };
  let sentLevel: MeterLevel = 'ok';
  let changeAt = Number.NEGATIVE_INFINITY;
  let held = false;
  const sendChange = (): void => {
    held = false;
    if (level.value === sentLevel) return;
    sentLevel = level.value;
    changeAt = deps.now();
    send('change');
  };
  const holdOver = (): boolean => deps.now() - changeAt >= holdMs;
  const stopSampling = sampler.create(deps, (next) => {
    reading.value = next;
    if (held && holdOver()) sendChange();
  });
  const stopSending = deps.repeat(sendMs, () => {
    send('interval');
  });
  watch(level, () => {
    if (holdOver()) sendChange();
    else held = true;
  });
  onScopeDispose(() => {
    stopSampling();
    stopSending();
  });
  return { reading, level };
};

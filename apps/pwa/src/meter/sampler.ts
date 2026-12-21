import type { Reading } from './meter-signals.ts';

// The resource meter's sampler (ADR 0063 § 15). A tick every `tickMs` measures event-loop lag
// as timer drift: how much later than asked the tick ran. Browsers throttle timers in a hidden
// tab, so a tick taken while the page is hidden, or the first one after it comes back, measures
// nothing. So does a tick more than `suspendMs` late: a phone that locks or a laptop that sleeps
// with the page still visible stops every timer, and the gap is a suspension, not a stall.
// Every `windowMs` the window closes into a reading: the worst lag in it (absent when no tick
// measured), the page's DOM node and rendered message counts, the daemon's frames per second
// over the window, and the JS heap where the browser exposes it. Timers, the clock and
// the page are all injected, so tests drive it without real time.

export interface PageCounts {
  domNodes: number;
  messages: number;
  // Frames the daemon has sent so far, a running total.
  frames: number;
  // Used JS heap in bytes; undefined where the browser does not expose it.
  heapBytes: number | undefined;
}

export interface SamplerDeps {
  repeat: (ms: number, tick: () => void) => () => void;
  now: () => number;
  visible: () => boolean;
  read: () => PageCounts;
}

const tickMs = 250;
const windowMs = 2000;
const suspendMs = 10_000;
const mb = 1024 * 1024;

// Starts sampling; the result stops it.
const create = (deps: SamplerDeps, onReading: (reading: Reading) => void): (() => void) => {
  let last = deps.now();
  let lastVisible = deps.visible();
  let worstLag: number | undefined;
  let windowStart = last;
  let framesAtStart = deps.read().frames;
  const tick = (): void => {
    const at = deps.now();
    const visible = deps.visible();
    const drift = at - last - tickMs;
    if (visible && lastVisible && drift <= suspendMs) worstLag = Math.max(worstLag ?? 0, drift, 0);
    last = at;
    lastVisible = visible;
    if (at - windowStart < windowMs) return;
    const counts = deps.read();
    const seconds = (at - windowStart) / 1000;
    onReading({
      ...(worstLag === undefined ? {} : { lagMs: worstLag }),
      domNodes: counts.domNodes,
      eventsPerSecond: Math.max(0, counts.frames - framesAtStart) / seconds,
      messages: counts.messages,
      ...(counts.heapBytes === undefined ? {} : { heapMb: counts.heapBytes / mb }),
    });
    worstLag = undefined;
    windowStart = at;
    framesAtStart = counts.frames;
  };
  return deps.repeat(tickMs, tick);
};

export const sampler: { create: typeof create; tickMs: number; windowMs: number } = {
  create,
  tickMs,
  windowMs,
};

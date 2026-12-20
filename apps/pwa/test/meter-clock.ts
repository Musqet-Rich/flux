import type { PageCounts, SamplerDeps } from '../src/meter/sampler.ts';

// A hand-driven clock and page for the meter's tests: `advance` moves time and fires every
// timer that falls due in order, `late` makes the next ticks run that much behind (a busy event
// loop), and the page's visibility and counts are plain fields.

export interface MeterClock {
  deps: SamplerDeps;
  page: PageCounts & { visible: boolean };
  advance: (ms: number) => void;
  late: (ms: number) => void;
  timers: () => number;
}

export const meterClock = (): MeterClock => {
  let time = 0;
  let lateBy = 0;
  let nextId = 0;
  const timers = new Map<number, { every: number; due: number; tick: () => void }>();
  const page = { visible: true, domNodes: 100, messages: 0, frames: 0, heapBytes: undefined };
  const deps: SamplerDeps = {
    repeat: (ms, tick) => {
      nextId += 1;
      const id = nextId;
      timers.set(id, { every: ms, due: time + ms, tick });
      return () => {
        timers.delete(id);
      };
    },
    now: () => time,
    visible: () => page.visible,
    read: () => ({ ...page }),
  };
  const advance = (ms: number): void => {
    const end = time + ms;
    for (;;) {
      const next = [...timers.values()].toSorted((a, b) => a.due - b.due)[0];
      if (next === undefined || next.due + lateBy > end) break;
      time = next.due + lateBy;
      lateBy = 0;
      next.due = time + next.every;
      next.tick();
    }
    time = end;
  };
  return {
    deps,
    page,
    advance,
    late: (ms) => {
      lateBy = ms;
    },
    timers: () => timers.size,
  };
};

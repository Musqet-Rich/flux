import type { HarnessKind, RateWindow } from '@flux/protocol';

import { sendGate } from './send-gate.ts';
import type { Hold } from './stuck-clock.ts';

// The rate-limit holds on each harness (ADR 0042 § 7), from its `rate_limit` readings, for § 10's
// clocks: a reading with a window at utilisation 1 before its `resetsAt` starts a hold, or carries
// the running one on, until the last such window resets; a later reading that shows none ends it
// there. Kept for 6 hours, longer than any clock a hold could still move.

export interface RateHolds {
  observe: (harness: HarnessKind, windows: readonly RateWindow[], at: number) => void;
  // The holds up to `t`, the running one cut at `t`.
  until: (harness: HarnessKind, t: number) => Hold[];
  // The hold running at `t`; null when none.
  running: (harness: HarnessKind, t: number) => Hold | null;
}

const keepMs = 6 * 60 * 60_000;

export const rateHolds = (): RateHolds => {
  const holds = new Map<HarnessKind, Hold[]>();
  const listOf = (harness: HarnessKind): Hold[] => holds.get(harness) ?? [];
  return {
    observe: (harness, windows, at) => {
      const list = listOf(harness).filter((h) => at - h.to < keepMs);
      holds.set(harness, list);
      const last = list.at(-1);
      const runs = last !== undefined && last.to > at;
      const until = sendGate.limitedUntil(windows, at);
      if (runs) last.to = until ?? at;
      else if (until !== null) list.push({ from: at, to: until });
    },
    until: (harness, t) =>
      listOf(harness)
        .filter((h) => h.from < t)
        .map((h) => ({ from: h.from, to: Math.min(h.to, t) })),
    running: (harness, t) => listOf(harness).find((h) => h.from <= t && t < h.to) ?? null,
  };
};

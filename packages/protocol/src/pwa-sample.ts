import { guards } from './guards.ts';

// One reading of the PWA's resource meter (ADR 0063 § 15), sent as `pwa.sample` at a fixed
// interval and on each change of colour. The box writes it to its process log and never acts on
// it. `lagMs` is the worst event-loop lag (timer drift) over the sampling window, absent when
// the page was hidden for all of it; `heapMb` is the used JS heap, absent where the browser does
// not expose it. A signal the browser lacks is absent, never zero.

const levels = ['ok', 'amber', 'red'] as const;
export type MeterLevel = (typeof levels)[number];

const causes = ['interval', 'change'] as const;

export interface PwaSample {
  level: MeterLevel;
  cause: (typeof causes)[number];
  lagMs?: number;
  domNodes: number;
  eventsPerSecond: number;
  messages: number;
  heapMb?: number;
}

const { isRecord, isNumber, isInteger, isOneOf, isOptional } = guards;

const isAmount = (v: unknown): v is number => isNumber(v) && v >= 0;

const isPwaSample = (v: unknown): v is PwaSample =>
  isRecord(v) &&
  isOneOf(v['level'], levels) &&
  isOneOf(v['cause'], causes) &&
  isOptional(v['lagMs'], isAmount) &&
  isInteger(v['domNodes']) &&
  isAmount(v['eventsPerSecond']) &&
  isInteger(v['messages']) &&
  isOptional(v['heapMb'], isAmount);

export const pwaSample: { levels: readonly MeterLevel[]; is: typeof isPwaSample } = {
  levels,
  is: isPwaSample,
};

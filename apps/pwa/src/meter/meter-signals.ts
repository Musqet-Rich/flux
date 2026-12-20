import type { MeterLevel, PwaSample } from '@flux/protocol';

// The resource meter's signals (ADR 0063 § 15) and how a reading is coloured. Each signal has
// an amber and a red mark (meter-thresholds.ts); a value above a mark takes its colour, and the
// meter takes the worst colour among them. A signal the browser lacks is absent from the reading
// and colours nothing, so it can never turn the meter.

export type Reading = Omit<PwaSample, 'level' | 'cause'>;
export type SignalName = keyof Reading;

export interface Marks {
  amber: number;
  red: number;
}
export type Thresholds = Record<SignalName, Marks>;

export interface Signal {
  name: SignalName;
  label: string;
  unit: string;
}

const signals: readonly Signal[] = [
  { name: 'lagMs', label: 'Event-loop lag', unit: 'ms' },
  { name: 'domNodes', label: 'DOM nodes', unit: '' },
  { name: 'eventsPerSecond', label: 'Daemon events', unit: '/s' },
  { name: 'messages', label: 'Rendered messages', unit: '' },
  { name: 'heapMb', label: 'JS heap', unit: 'MB' },
];

// Where a phone starts to feel it: a lag past 100 ms is a dropped tap, past 300 ms a stall.
const defaults: Thresholds = {
  lagMs: { amber: 100, red: 300 },
  domNodes: { amber: 15_000, red: 40_000 },
  eventsPerSecond: { amber: 20, red: 60 },
  messages: { amber: 500, red: 1500 },
  heapMb: { amber: 300, red: 800 },
};

const rank: Record<MeterLevel, number> = { ok: 0, amber: 1, red: 2 };

const levelOf = (value: number | undefined, marks: Marks): MeterLevel => {
  if (value === undefined) return 'ok';
  if (value > marks.red) return 'red';
  return value > marks.amber ? 'amber' : 'ok';
};

const worst = (reading: Reading, thresholds: Thresholds): MeterLevel =>
  signals.reduce<MeterLevel>((level, { name }) => {
    const own = levelOf(reading[name], thresholds[name]);
    return rank[own] > rank[level] ? own : level;
  }, 'ok');

export const meterSignals: {
  signals: readonly Signal[];
  defaults: Thresholds;
  levelOf: typeof levelOf;
  worst: typeof worst;
} = { signals, defaults, levelOf, worst };

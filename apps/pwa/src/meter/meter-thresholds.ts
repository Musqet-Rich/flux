import type { Ref } from 'vue';
import { ref } from 'vue';

import type { SyncStorage } from '../browser-storage.ts';
import { browserStorage } from '../browser-storage.ts';
import type { Marks, SignalName, Thresholds } from './meter-signals.ts';
import { meterSignals } from './meter-signals.ts';

// The resource meter's amber and red marks (ADR 0063 § 15): this device's own, kept in its
// `localStorage` beside the appearance and never sent to the box, since what the page can bear
// is the device's. `current` is reactive, so a changed mark recolours the meter at once, with no
// reload. A stored mark that is not a valid pair reads as the default.

const storageKey = 'meterThresholds';

const problem = (marks: Marks): string | null => {
  if (!Number.isFinite(marks.amber) || !Number.isFinite(marks.red)) return 'Enter a number.';
  if (marks.amber <= 0) return 'Amber must be above 0.';
  return marks.red > marks.amber ? null : 'Red must be above amber.';
};

const isMarks = (value: unknown): value is Marks =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'amber') === 'number' &&
  typeof Reflect.get(value, 'red') === 'number';

const parse = (text: string | null): Thresholds => {
  const thresholds = { ...meterSignals.defaults };
  if (text === null) return thresholds;
  let stored: unknown = null;
  try {
    stored = JSON.parse(text);
  } catch {
    return thresholds;
  }
  if (typeof stored !== 'object' || stored === null) return thresholds;
  for (const { name } of meterSignals.signals) {
    const marks: unknown = Reflect.get(stored, name);
    if (isMarks(marks) && problem(marks) === null) thresholds[name] = marks;
  }
  return thresholds;
};

export interface MeterThresholds {
  current: Ref<Thresholds>;
  // Sets one signal's marks, or leaves them and says why not.
  set: (name: SignalName, marks: Marks) => string | null;
}

const create = (storage: SyncStorage): MeterThresholds => {
  const current = ref(parse(storage.getItem(storageKey)));
  return {
    current,
    set: (name, marks) => {
      const wrong = problem(marks);
      if (wrong !== null) return wrong;
      current.value = { ...current.value, [name]: { amber: marks.amber, red: marks.red } };
      storage.setItem(storageKey, JSON.stringify(current.value));
      return null;
    },
  };
};

// The page's one set; tests make their own over a map.
const shared = create(browserStorage);

export const meterThresholds: {
  create: typeof create;
  shared: MeterThresholds;
  problem: typeof problem;
  storageKey: string;
} = { create, shared, problem, storageKey };

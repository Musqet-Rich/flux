// How often a kind of step was tried, how often fluxd took it, and how often it then did what it is for.
export interface TrialCount {
  readonly tried: number;
  readonly accepted: number;
  readonly worked: number;
}

export type TrialCounts = ReadonlyMap<string, TrialCount>;

const add = (a: TrialCount | undefined, b: TrialCount): TrialCount => ({
  tried: (a?.tried ?? 0) + b.tried,
  accepted: (a?.accepted ?? 0) + b.accepted,
  worked: (a?.worked ?? 0) + b.worked,
});

const sum = (all: Iterable<TrialCounts>): TrialCounts => {
  const sums = new Map<string, TrialCount>();
  for (const one of all)
    for (const [kind, count] of one) sums.set(kind, add(sums.get(kind), count));
  return sums;
};

// A step that is refused each time looks like one that went well, as no rule is broken by it.
const empty = (counts: TrialCounts, kinds: Iterable<string> = counts.keys()): string[] =>
  [...kinds].flatMap((kind) => {
    const { accepted = 0, worked = 0 } = counts.get(kind) ?? {};
    if (accepted === 0) return [`${kind}: never taken`];
    return worked === 0 ? [`${kind}: never did what it is for`] : [];
  });

const lines = (counts: TrialCounts): string[] =>
  [...counts].map(
    ([kind, { tried, accepted, worked }]) =>
      `${kind}: ${String(tried)} tried, ${String(accepted)} taken, ${String(worked)} worked`,
  );

// What neither the log nor an agent knows, so that one that was never tried is seen as well.
const ofTheRun = [
  'a kill',
  'a kill during an update',
  'a sleep',
  'a death at rest',
  'an order in the middle of losses',
  'a crash in a turn of its own',
  'crashes in its own turns, at once',
  'crashes in its own turns, over an hour apart',
  'crashes in its own turns, at once, while a message waits for its files',
  'crashes in its own turns, over an hour apart, while a message waits for its files',
  'a restart within a limit',
  'a limit of one while others work on',
  '"Go on" for the last of the row',
  'a longer pause after 10 wakes in an hour',
  'an update',
  'an update that waits for ten minutes',
  'a way back',
  'a way back from a version that never came up',
] as const;

export type RunKind = (typeof ofTheRun)[number];

interface Counter {
  readonly counts: TrialCounts;
  readonly count: (kind: RunKind, went: Partial<TrialCount>) => void;
}

const counter = (): Counter => {
  const counts = new Map<string, TrialCount>(
    ofTheRun.map((kind) => [kind, { tried: 0, accepted: 0, worked: 0 }]),
  );
  return {
    counts,
    count: (kind, { tried = 0, accepted = 0, worked = 0 }) => {
      counts.set(kind, add(counts.get(kind), { tried, accepted, worked }));
    },
  };
};

export const trialCount = { sum, empty, lines, counter };

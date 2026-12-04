// The session meter's one line (docs/protocol.md § 7 Session meter): a reading the agent gets at
// the end of each write while the session's meter is on, so it can see how full its context is
// and choose a clean break to compact by itself. It reports and never instructs: Freehand's meter
// is a bare footer, and Claude Code's many reminders roughly doubled its turns in the same tests.
// Pure; the supervisor gathers the numbers (supervisor-meter.ts).

export interface MeterReading {
  // The context size and the amber threshold it is measured against; absent when unknown.
  context?: { tokens: number; high: number };
  // The current run so far, from the write that started it from idle; absent when this write is
  // the one starting it, since nothing has run yet.
  run?: { ms: number; tokens: number };
}

const thousands = (n: number): string => `${Math.round(n / 1000)}k`;

// The size is rounded down, so a session just under the threshold never reads as at it.
const size = (n: number): string => `${Math.floor(n / 1000)}k`;

const tokenCount = (n: number): string => {
  if (n >= 999_500) return `${(n / 1_000_000).toFixed(1)}M`;
  return n >= 1000 ? thousands(n) : String(n);
};

const minute = 60_000;

const duration = (ms: number): string => {
  const minutes = Math.floor(ms / minute);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

// Null when there is nothing to report.
const line = (reading: MeterReading): string | null => {
  const { context, run } = reading;
  const parts = [
    ...(context === undefined ? [] : [`ctx ${size(context.tokens)} / ${thousands(context.high)}`]),
    ...(run === undefined ? [] : [`${duration(run.ms)} on task`]),
    ...(run === undefined || run.tokens === 0 ? [] : [`${tokenCount(run.tokens)} tokens`]),
  ];
  return parts.length === 0 ? null : `meter: ${parts.join(', ')}`;
};

export const sessionMeter: { line: typeof line } = { line };

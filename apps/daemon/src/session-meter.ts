// The session meter's one line (docs/protocol.md § 7 Session meter): a reading the agent gets at
// the end of each write while the session's meter is on, so it can see how full its context is
// and choose a clean break to compact by itself. It reports and never instructs: Freehand's meter
// is a bare footer, and Claude Code's many reminders roughly doubled its turns in the same tests.
// Pure; the supervisor gathers the numbers (supervisor-meter.ts).

// Where the span starts: the session's last compaction, its last `/clear`, or its creation when
// it has had neither.
export type SpanStart = 'compaction' | 'clear' | 'start';

export interface MeterReading {
  // The context size and the amber threshold it is measured against; absent when unknown.
  context?: { tokens: number; high: number };
  // The time and tokens since the span's start.
  span?: { ms: number; tokens: number; from: SpanStart };
}

const since: Record<SpanStart, string> = {
  compaction: 'since last compaction',
  clear: 'since /clear',
  start: 'since the session started',
};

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

const spanPart = (span: NonNullable<MeterReading['span']>): string => {
  const tokens = span.tokens === 0 ? '' : ` and ${tokenCount(span.tokens)} tokens`;
  return `${duration(span.ms)}${tokens} ${since[span.from]}`;
};

// Null when there is nothing to report.
const line = (reading: MeterReading): string | null => {
  const { context, span } = reading;
  const parts = [
    ...(context === undefined ? [] : [`ctx ${size(context.tokens)} / ${thousands(context.high)}`]),
    ...(span === undefined ? [] : [spanPart(span)]),
  ];
  return parts.length === 0 ? null : `meter: ${parts.join(', ')}`;
};

export const sessionMeter: { line: typeof line } = { line };

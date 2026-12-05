import { contextLevel } from './context-level.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { MeterReading, SpanStart } from './session-meter.ts';
import { sessionMeter } from './session-meter.ts';
import type { MeterSpanRow } from './session-meter-columns.ts';
import type { Context } from './supervisor-context.ts';

// The supervisor's side of the session meter (session-meter.ts, docs/protocol.md § 7): it counts
// the main agent's tokens since the session's last compaction or `/clear`, and appends the line
// to the agent-bound text of a write while the session's meter is on. Delivered on the write, not
// by a hook: one line per user message, the same for every harness, with no extra process and no
// `--settings` seam. The span lives on the session row, its start and count written together, so
// a daemon restart carries it and nothing is kept in memory.

const now = (ctx: Context): number => (ctx.now ?? Date.now)();

// Where the span starts: the compaction or `/clear` that started it last; for a session with
// neither since the row's meter columns came, the newer of its last compaction before them (the
// context tracker's `compactedAt`) and its last `/clear` (the log's marker), else its creation.
const startOf = (ctx: Context, span: MeterSpanRow): { at: number; from: SpanStart } => {
  if (span.since !== null && span.from !== null) {
    return { at: Date.parse(span.since), from: span.from };
  }
  const { session, sessions, log } = ctx;
  const { compactedAt } = sessions.context(session);
  const cleared = log.lastOfType(session, 'session.cleared');
  const starts: { at: number; from: SpanStart }[] = [
    { at: Date.parse(sessions.get(session).createdAt), from: 'start' },
    ...(cleared === null ? [] : [{ at: Date.parse(cleared.ts), from: 'clear' as const }]),
    ...(compactedAt === null ? [] : [{ at: Date.parse(compactedAt), from: 'compaction' as const }]),
  ];
  return starts.reduce((a, b) => (b.at >= a.at ? b : a));
};

// Every main-agent model call counts, the nudge sequence's included, whether or not the meter is
// on, so turning it on reads true. The sequence's notes turn comes before the compaction it asks
// for, so a successful one leaves none of it in the count.
const reading = (ctx: Context, tokens: number): void => {
  ctx.sessions.addMeterTokens(ctx.session, tokens);
};

// A main-agent compaction the harness reported a success starts the span again.
const compacted = (ctx: Context): void => {
  ctx.sessions.startMeterSpan(ctx.session, 'compaction');
};

// The size shown (protocol `contextTokens`) against the amber threshold the level is judged by.
const contextPart = (ctx: Context): MeterReading => {
  const c = ctx.sessions.context(ctx.session);
  if (c.tokens === null) return {};
  const flux = ctx.settings?.get();
  const thresholds = {
    high: flux?.contextHighTokens ?? contextLevel.defaults.high,
    red: flux?.contextRedTokens ?? contextLevel.defaults.red,
  };
  return { context: { tokens: c.tokens, high: contextLevel.effective(thresholds, c.window).high } };
};

// The text the agent is sent for a write delivered as it arrived; the logged `msg.user` is the
// caller's and stays as it was. A slash command never carries the line.
const appended = (ctx: Context, text: string, prompt: string): string => {
  if (nudgeTexts.isCommand(text) || ctx.sessions.get(ctx.session).meter !== true) return prompt;
  const row = ctx.sessions.meterSpan(ctx.session);
  const { at, from } = startOf(ctx, row);
  const span = { ms: Math.max(0, now(ctx) - at), tokens: row.tokens, from };
  const line = sessionMeter.line({ ...contextPart(ctx), span });
  return line === null ? prompt : `${prompt}\n\n${line}`;
};

export const supervisorMeter: {
  reading: typeof reading;
  compacted: typeof compacted;
  appended: typeof appended;
} = { reading, compacted, appended };

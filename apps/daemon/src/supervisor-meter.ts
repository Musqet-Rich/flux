import { contextLevel } from './context-level.ts';
import { nudgeTexts } from './nudge-texts.ts';
import type { MeterReading } from './session-meter.ts';
import { sessionMeter } from './session-meter.ts';
import type { Context } from './supervisor-context.ts';

// The supervisor's side of the session meter (session-meter.ts, docs/protocol.md § 7): it keeps
// the current run's clock and token count, and appends the line to the agent-bound text of a
// write while the session's meter is on. Delivered on the write, not by a hook: one line per
// user message, the same for every harness, with no extra process and no `--settings` seam.

// The run in progress: when the write that started it from idle was sent, and the prompt sizes of
// the main agent's model calls since, summed. Nudge-sequence readings are not counted. A write a
// nudge sequence held is `held` until the first reading outside the sequence, its own turn's, and
// its clock starts then, so the notes and compact turns are not time on task.
export interface MeterRun {
  at: number;
  tokens: number;
  held: boolean;
}

const now = (ctx: Context): number => (ctx.now ?? Date.now)();

// A write that starts a run from idle starts the clock, whether or not the meter is on, so turning
// it on mid-run reads true. A command that only sets or shows something (`/model`, `/compact`)
// starts no task; one that does work (a skill) does.
const wrote = (ctx: Context, text: string, starts: boolean, held: boolean): void => {
  if (starts && !nudgeTexts.isSetting(text)) ctx.run = { at: now(ctx), tokens: 0, held };
};

const reading = (ctx: Context, tokens: number, inSequence: boolean): void => {
  const { run } = ctx;
  if (run === null || inSequence) return;
  if (run.held) {
    run.at = now(ctx);
    run.held = false;
  }
  run.tokens += tokens;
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
// caller's and stays as it was. A write that starts the run reports no time or tokens yet.
const appended = (ctx: Context, text: string, prompt: string, starts: boolean): string => {
  if (nudgeTexts.isCommand(text) || ctx.sessions.get(ctx.session).meter !== true) return prompt;
  const { run } = ctx;
  const line = sessionMeter.line({
    ...contextPart(ctx),
    ...(starts || run === null ? {} : { run: { ms: now(ctx) - run.at, tokens: run.tokens } }),
  });
  return line === null ? prompt : `${prompt}\n\n${line}`;
};

export const supervisorMeter: {
  wrote: typeof wrote;
  reading: typeof reading;
  appended: typeof appended;
} = { wrote, reading, appended };

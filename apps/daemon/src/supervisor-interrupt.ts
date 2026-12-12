import type { Context } from './supervisor-context.ts';

// The operator's interrupt as the supervisor delivers it to the harness (architecture.md § Harness
// traps). Stopped between a write that starts a turn and that turn's first line, a harness that has
// not read the write yet loses it, while one stopped a moment later keeps it in its history: the
// operator could not tell which they got. So a stop that comes there waits for the turn to open
// (the line that tells supervisor-turns.ts it started), and the write is always in the history of
// the turn it stopped. A turn that never opens is stopped once the grace runs out, and a second
// interrupt stops at once. A harness that aborts in place (pi) takes a stop that lands before its
// run streams as a no-op and then runs the turn anyway, so a stop sent early is sent again when
// the turn opens.

const defaultGraceMs = 10_000;

type InterruptState = Pick<
  Context,
  'agent' | 'fromSend' | 'started' | 'deferredStop' | 'stopOnOpen' | 'interruptGraceMs'
>;

const clearWait = (ctx: InterruptState): void => {
  if (ctx.deferredStop !== null) clearTimeout(ctx.deferredStop);
  ctx.deferredStop = null;
};

// The process is gone, the turn ended, or a write starts another: a held stop was for the turn
// it was sent to, so nothing waits any more.
const forget = (ctx: InterruptState): void => {
  clearWait(ctx);
  ctx.stopOnOpen = false;
};

const stopNow = (ctx: InterruptState): void => {
  forget(ctx);
  ctx.agent?.interrupt();
};

// Stopped before the turn opened: now, and again once it does.
const stopEarly = (ctx: InterruptState): void => {
  clearWait(ctx);
  ctx.stopOnOpen = true;
  ctx.agent?.interrupt();
};

// After the supervisor's own bookkeeping for the interrupt.
const stop = (ctx: InterruptState): void => {
  if (!ctx.fromSend || ctx.started) {
    stopNow(ctx);
    return;
  }
  if (ctx.deferredStop !== null || ctx.stopOnOpen) {
    stopEarly(ctx);
    return;
  }
  const timer = setTimeout(() => {
    if (ctx.deferredStop === timer) stopEarly(ctx);
  }, ctx.interruptGraceMs ?? defaultGraceMs);
  timer.unref();
  ctx.deferredStop = timer;
};

// The turn's first line: a stop that waited for it, or was sent before it, goes now.
const opened = (ctx: InterruptState): void => {
  if (ctx.deferredStop !== null || ctx.stopOnOpen) stopNow(ctx);
};

export const supervisorInterrupt: {
  stop: typeof stop;
  opened: typeof opened;
  forget: typeof forget;
} = { stop, opened, forget };

import type { Context } from './supervisor-context.ts';

// The operator's interrupt as the supervisor delivers it to the harness (architecture.md § Harness
// traps). Stopped between a write that starts a turn and that turn's first line, a harness that has
// not read the write yet loses it, while one stopped a moment later keeps it in its history: the
// operator could not tell which they got. So a stop that comes there waits for the turn to open
// (the line that tells supervisor-turns.ts it started), and the write is always in the history of
// the turn it stopped. A turn that never opens is stopped once the grace runs out, and a second
// interrupt stops at once.

const defaultGraceMs = 10_000;

type InterruptState = Pick<
  Context,
  'agent' | 'fromSend' | 'started' | 'deferredStop' | 'interruptGraceMs'
>;

// The process is gone, or the stop goes now: nothing waits for a turn any more.
const forget = (ctx: InterruptState): void => {
  if (ctx.deferredStop !== null) clearTimeout(ctx.deferredStop);
  ctx.deferredStop = null;
};

const stopNow = (ctx: InterruptState): void => {
  forget(ctx);
  ctx.agent?.interrupt();
};

// After the supervisor's own bookkeeping for the interrupt.
const stop = (ctx: InterruptState): void => {
  if (!ctx.fromSend || ctx.started || ctx.deferredStop !== null) {
    stopNow(ctx);
    return;
  }
  const timer = setTimeout(() => {
    if (ctx.deferredStop === timer) stopNow(ctx);
  }, ctx.interruptGraceMs ?? defaultGraceMs);
  timer.unref();
  ctx.deferredStop = timer;
};

// The turn's first line: a stop that waited for it goes now.
const opened = (ctx: InterruptState): void => {
  if (ctx.deferredStop !== null) stopNow(ctx);
};

export const supervisorInterrupt: {
  stop: typeof stop;
  opened: typeof opened;
  forget: typeof forget;
} = { stop, opened, forget };

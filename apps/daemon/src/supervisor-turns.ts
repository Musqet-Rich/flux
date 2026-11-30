import type { Context } from './supervisor-context.ts';
import type { SendFrom } from './supervisor-types.ts';

// Which turn is whose (ADR 0042 § 20), for the supervisor: whether a write starts a turn, whether a
// turn that ends was started by a write, and who is at the session now.
//
// A write sent while a turn runs is pending: Claude may run it as a turn of its own after that one,
// or fold it into it. A turn that starts with no idle send behind it takes the oldest pending write
// as its own. While anything is pending a new write passes straight through and a turn's end is
// not checked as self-started, so nothing is ever sent ahead of a pending write. When a turn ends
// with writes still pending and no turn starts within the settle window, they were folded in and
// are forgotten, so the bookkeeping always comes back to a known state. Wrong guesses err towards
// a write let through unchecked or a turn checked as self-started, never towards a nudge or
// `/compact` bound to the wrong turn.

const defaultSettleMs = 5000;

const clearSettle = (ctx: Context): void => {
  if (ctx.settle !== null) clearTimeout(ctx.settle);
  ctx.settle = null;
};

const forget = (ctx: Context, timer: ReturnType<typeof setTimeout>): Promise<void> => {
  if (ctx.settle === timer && !ctx.started) {
    ctx.settle = null;
    ctx.queued = [];
  }
  return Promise.resolve();
};

// Run on the line queue, so it never interleaves with a line; a turn that started meanwhile has
// already cleared it.
const armSettle = (ctx: Context): void => {
  clearSettle(ctx);
  const timer = setTimeout(() => {
    ctx.queue = ctx.queue.catch(() => {}).then(() => forget(ctx, timer));
  }, ctx.settleMs ?? defaultSettleMs);
  timer.unref();
  ctx.settle = timer;
};

// No turn is running or waiting on an answer, and no write is pending.
const startsTurn = (ctx: Context): boolean =>
  ctx.state !== 'running' && ctx.state !== 'waiting_user' && ctx.queued.length === 0;

const markWrite = (ctx: Context, from: SendFrom, starts: boolean): void => {
  if (!starts) {
    ctx.queued.push(from);
    // Sent between turns: its own turn may be a moment away, so the window starts again.
    if (ctx.settle !== null) armSettle(ctx);
    return;
  }
  clearSettle(ctx);
  ctx.operatorTurn = from === 'operator';
  ctx.queued = [];
  ctx.fromSend = true;
  ctx.started = false;
};

// The first line of a turn.
const started = (ctx: Context): void => {
  if (ctx.started) return;
  ctx.started = true;
  clearSettle(ctx);
  if (ctx.fromSend || ctx.queued.length === 0) return;
  ctx.operatorTurn = ctx.queued.shift() === 'operator';
  ctx.fromSend = true;
};

// A turn ended: whether a write started it, and whether one is still pending behind it.
const ended = (ctx: Context): { fromSend: boolean; unconsumed: boolean } => {
  const out = { fromSend: ctx.fromSend, unconsumed: ctx.queued.length > 0 };
  ctx.operatorTurn = false;
  ctx.fromSend = false;
  ctx.started = false;
  if (out.unconsumed) armSettle(ctx);
  return out;
};

// The process is gone: nothing it was sent is pending any more.
const reset = (ctx: Context): void => {
  clearSettle(ctx);
  ctx.operatorTurn = false;
  ctx.queued = [];
  ctx.fromSend = false;
  ctx.started = false;
};

const operatorAt = (ctx: Context): boolean => ctx.operatorTurn || ctx.queued.includes('operator');

export const supervisorTurns: {
  startsTurn: typeof startsTurn;
  markWrite: typeof markWrite;
  started: typeof started;
  ended: typeof ended;
  reset: typeof reset;
  operatorAt: typeof operatorAt;
} = { startsTurn, markWrite, started, ended, reset, operatorAt };

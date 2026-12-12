import { DaemonError } from './daemon-error.ts';
import type { Context } from './supervisor-context.ts';
import type { SendFrom } from './supervisor-types.ts';
import { turnProvenance } from './turn-provenance.ts';

// Which turn is whose (ADR 0042 § 20), for the supervisor: whether a write starts a turn, whether a
// turn that ends was started by a write, and who is at the session now.
//
// A write sent while a turn runs is pending: Claude may run it as a turn of its own after that one,
// or fold it into it. A turn opens with its first line (Claude's `init`, a `status: requesting`, a
// reading or a compaction line); one that opens with no idle send behind it takes the oldest
// pending write as its own. While anything is pending a new write passes straight through and a
// turn's end is not checked as self-started, so nothing is sent ahead of a pending write. When a
// turn ends with writes still pending, they are forgotten as folded in only if no turn opens within
// the settle window (30 seconds), which a hook starting restarts, so the bookkeeping always comes
// back to a known state. Wrong guesses let a write through unchecked or check a turn as
// self-started; a nudge can be bound to the wrong turn only if a pending write's turn shows no
// line at all for the whole window. Claude echoes each plain write as it reads it
// (`--replay-user-messages`): a pending write whose echo is read while a turn runs was folded into
// that turn, so it stops being pending at once and the turn's end leaves nothing waiting, with no
// window. The settle window is for what no echo settles: a harness that echoes nothing, a slash
// command (whose replay is its output, if anything), an echo that matched no write, or one taken
// for the turn's own write because the turn's own echo never came.

const defaultSettleMs = 30_000;

// The part of the supervisor's state this works on.
export type TurnState = Pick<
  Context,
  | 'state'
  | 'queued'
  | 'fromSend'
  | 'started'
  | 'ownEcho'
  | 'operatorTurn'
  | 'settle'
  | 'settleMs'
  | 'queue'
  | 'provenance'
  | 'session'
  | 'waits'
>;

const clearSettle = (ctx: TurnState): void => {
  if (ctx.settle !== null) clearTimeout(ctx.settle);
  ctx.settle = null;
};

// The writes were folded into the turn that just ended: Claude reads a write sent mid-turn into
// that turn, and no turn of their own came. Nothing is logged for it, so it is said here, and the
// session's waits (ADR 0046 § 1) are told, as the session is now idle with nothing pending.
const forget = (ctx: TurnState, timer: ReturnType<typeof setTimeout>): Promise<void> => {
  if (ctx.settle === timer && !ctx.started) {
    const writes = turnProvenance.inFlight(ctx).queued.map((w) => w.seq);
    ctx.settle = null;
    ctx.queued = [];
    turnProvenance.settled(ctx);
    console.error(
      `flux daemon: session ${ctx.session}: no turn took message(s) ${writes.join(', ') || '(none logged)'} within the settle window; taken as folded into the last turn`,
    );
    ctx.waits?.settled(ctx.session);
  }
  return Promise.resolve();
};

// (Re)starts the window. When it runs out, the forgetting runs on the line queue, so it never
// interleaves with a line; a turn that opened meanwhile has already cleared the window.
const armSettle = (ctx: TurnState): void => {
  clearSettle(ctx);
  const timer = setTimeout(() => {
    ctx.queue = ctx.queue.catch(() => {}).then(() => forget(ctx, timer));
  }, ctx.settleMs ?? defaultSettleMs);
  timer.unref();
  ctx.settle = timer;
};

// No turn is running or waiting on an answer, and no write is pending.
const idle = (ctx: TurnState): boolean =>
  ctx.state !== 'running' && ctx.state !== 'waiting_user' && ctx.queued.length === 0;

// Idle, and no compaction's own turn runs: that turn began with the session idle, but a write sent
// during it is read after it, as the next turn.
const startsTurn = (ctx: TurnState): boolean => idle(ctx) && !turnProvenance.inCompaction(ctx);

// Every write's id, shared with the provenance (turn-provenance.ts), so an echo the binder matches
// marks that same write there, not another with the same text.
let lastWrite = 0;

// A write sent, with its text, to match its echo. Returns the write's id.
const markWrite = (ctx: TurnState, from: SendFrom, starts: boolean, text: string): number => {
  lastWrite += 1;
  const id = lastWrite;
  if (!starts) {
    ctx.queued.push({ from, text, id });
    // Sent between turns: its own turn may be a moment away, so the window starts again.
    if (ctx.settle !== null) armSettle(ctx);
    return id;
  }
  clearSettle(ctx);
  ctx.operatorTurn = from === 'operator';
  ctx.queued = [];
  ctx.fromSend = true;
  ctx.started = false;
  ctx.ownEcho = text;
  return id;
};

// The first line of a turn.
const started = (ctx: TurnState): void => {
  if (ctx.started) return;
  ctx.started = true;
  clearSettle(ctx);
  const own = ctx.fromSend ? undefined : ctx.queued.shift();
  if (own === undefined) return;
  ctx.operatorTurn = own.from === 'operator';
  ctx.ownEcho = own.text;
  ctx.fromSend = true;
};

// A write's echo. The turn's own write's is used up whenever it comes. Read while a turn runs, any
// other is a pending write's folded into that turn: no longer pending, and its sender is at the
// turn. Returns that write's id, or null when it was none.
const echoed = (ctx: TurnState, text: string): number | null => {
  if (ctx.ownEcho === text) {
    ctx.ownEcho = null;
    return null;
  }
  // A compaction's own turn folds nothing in: an echo read in it is the next turn's write's.
  if (!ctx.started || turnProvenance.inCompaction(ctx)) return null;
  const at = ctx.queued.findIndex((w) => w.text === text);
  const [write] = at === -1 ? [] : ctx.queued.splice(at, 1);
  if (write === undefined) return null;
  if (write.from === 'operator') ctx.operatorTurn = true;
  return write.id;
};

// A hook starting between turns: a turn is on its way, so the window starts again.
const stirring = (ctx: TurnState): void => {
  if (ctx.settle !== null) armSettle(ctx);
};

// A turn ended: whether a write started it, and whether one is still pending behind it.
const ended = (ctx: TurnState): { fromSend: boolean; unconsumed: boolean } => {
  const out = { fromSend: ctx.fromSend, unconsumed: ctx.queued.length > 0 };
  ctx.operatorTurn = false;
  ctx.fromSend = false;
  ctx.started = false;
  ctx.ownEcho = null;
  if (out.unconsumed) armSettle(ctx);
  return out;
};

// A line's binder signals: a hook starting, and a write's echo, which read inside the running turn
// folds a pending write into it, for the provenance too, so that turn's end consumes it.
const heard = (ctx: TurnState, mapped: { hookStarted?: boolean; echoed?: string }): void => {
  if (mapped.hookStarted === true) stirring(ctx);
  const id = mapped.echoed === undefined ? null : echoed(ctx, mapped.echoed);
  if (id !== null) turnProvenance.echoed(ctx, id);
};

// The process is gone: nothing it was sent is pending any more.
const reset = (ctx: TurnState): void => {
  clearSettle(ctx);
  ctx.operatorTurn = false;
  ctx.queued = [];
  ctx.fromSend = false;
  ctx.started = false;
  ctx.ownEcho = null;
};

// The operator interrupted: whatever was pending will not be run (ADR 0042 § 4). A session already
// idle logs nothing for it, so its waits are told (ADR 0046 § 1); they look once the provenance
// has forgotten its writes too, as the supervisor does that next, in the same tick.
const interrupted = (ctx: TurnState): void => {
  clearSettle(ctx);
  ctx.queued = [];
  ctx.waits?.settled(ctx.session);
};

// A wake is a daemon-originated send (ADR 0042 § 4): it must start a turn of its own, so it is
// refused when a write got in while it was prepared, never folded into that write's turn.
const refuseWake = (ctx: Context, from: SendFrom): void => {
  // Not refused during a compaction's own turn: the wake waits for the turn after it, its own, and
  // a refusal there would only be retried until the compaction ends.
  if (from !== 'wake' || (idle(ctx) && !turnProvenance.hasUnconsumed(ctx))) return;
  throw new DaemonError('conflict', 'another write reached the session first');
};

const operatorAt = (ctx: TurnState): boolean =>
  ctx.operatorTurn || ctx.queued.some((w) => w.from === 'operator');

export const supervisorTurns: {
  startsTurn: typeof startsTurn;
  markWrite: typeof markWrite;
  started: typeof started;
  echoed: typeof echoed;
  heard: typeof heard;
  stirring: typeof stirring;
  ended: typeof ended;
  reset: typeof reset;
  interrupted: typeof interrupted;
  operatorAt: typeof operatorAt;
  refuseWake: typeof refuseWake;
} = {
  startsTurn,
  markWrite,
  started,
  echoed,
  heard,
  stirring,
  ended,
  reset,
  interrupted,
  operatorAt,
  refuseWake,
};

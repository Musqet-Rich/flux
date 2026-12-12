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
//
// Claude says when it has read a write: it echoes it (`--replay-user-messages`). For a write it
// echoes, the stop waits for that echo instead, so it belongs to the write, not to whichever turn
// opens or ends next: a turn Claude started itself may open again or end while the write is still
// unread, and a write sent in that gap does not take the stop with it. A write folded into the
// running turn is echoed inside it, and the stop then ends that turn, which carries it. Claude
// echoes no slash command (`/compact`, `/model`, a skill) and Flux matches no write that carried
// images, so a stop held for one of those, and any stop on a harness with no echo (pi, opencode),
// is released by the turn's opening line instead, and dropped when a turn ends before opening or
// a write starts another.

const defaultGraceMs = 10_000;

type InterruptState = Pick<
  Context,
  | 'agent'
  | 'record'
  | 'fromSend'
  | 'started'
  | 'ownEcho'
  | 'interrupting'
  | 'deferredStop'
  | 'stopOnOpen'
  | 'heldFor'
  | 'echoable'
  | 'sentSince'
  | 'interruptGraceMs'
>;

const held = (ctx: InterruptState): boolean => ctx.deferredStop !== null || ctx.stopOnOpen;

const clearWait = (ctx: InterruptState): void => {
  if (ctx.deferredStop !== null) clearTimeout(ctx.deferredStop);
  ctx.deferredStop = null;
};

const clear = (ctx: InterruptState): void => {
  clearWait(ctx);
  ctx.stopOnOpen = false;
  ctx.heldFor = null;
  ctx.sentSince = [];
};

// A stop dropped before it was ever sent leaves no interrupt behind, so the next exit is not
// counted as the operator's.
const drop = (ctx: InterruptState): void => {
  if (ctx.deferredStop !== null) ctx.interrupting = false;
  clear(ctx);
};

const stopNow = (ctx: InterruptState): void => {
  clear(ctx);
  ctx.agent?.interrupt();
};

// Stopped before the turn opened: now, and again once it does.
const stopEarly = (ctx: InterruptState): void => {
  clearWait(ctx);
  ctx.stopOnOpen = true;
  ctx.agent?.interrupt();
};

// `write`: the echo the stop waits for, or null to wait for the turn to open.
const hold = (ctx: InterruptState, write: string | null): void => {
  ctx.heldFor = write;
  const timer = setTimeout(() => {
    if (ctx.deferredStop === timer) stopEarly(ctx);
  }, ctx.interruptGraceMs ?? defaultGraceMs);
  timer.unref();
  ctx.deferredStop = timer;
};

// After the supervisor's own bookkeeping for the interrupt. A stop waits for an echoable write's
// echo while it is unread, even with a turn open: that turn may be one Claude started itself, with
// the write still to be read, and stopping it would lose the write. Any other stop waits while
// the turn has not opened.
const stop = (ctx: InterruptState): void => {
  const opening = ctx.fromSend && !ctx.started;
  if (held(ctx) && (ctx.heldFor !== null || opening)) stopEarly(ctx);
  else if (ctx.ownEcho !== null && ctx.ownEcho === ctx.echoable) hold(ctx, ctx.ownEcho);
  else if (opening) hold(ctx, null);
  else stopNow(ctx);
};

// The turn's first line: a stop that waited for it, or was sent before it, goes now. Not one
// waiting for its write's echo.
const opened = (ctx: InterruptState): void => {
  if (held(ctx) && ctx.heldFor === null) stopNow(ctx);
};

// Every write sent: one sent while a stop waits for an earlier write's echo is remembered, since
// Claude reads its writes in order and that write's echo shows the held one read.
const sent = (ctx: InterruptState, text: string): void => {
  if (ctx.heldFor !== null) ctx.sentSince.push(text);
};

// A write's echo: the stop held for that write, or for one sent before it, goes now. Echoes carry
// text only, so it is the text that is matched. The first echo of that text after the hold is the
// held write's, since Claude reads its writes in order; only if Claude never echoed it would a
// later write with the same text take the stop, and then that write's turn is the one stopped.
const read = (ctx: InterruptState, text: string): void => {
  if (ctx.heldFor === null) return;
  if (ctx.heldFor === text || ctx.sentSince.includes(text)) stopNow(ctx);
};

// A turn ended: a stop waiting for the turn to open was for that one. One waiting for its
// write's echo stays with the write. The turn's write is no longer one a stop could wait on.
const ended = (ctx: InterruptState): void => {
  ctx.echoable = null;
  if (held(ctx) && ctx.heldFor === null) drop(ctx);
};

// A write starts a turn: a stop waiting for an earlier turn to open is dropped, as at a turn's end
// (which comes first, but for a nudge sequence's own idle), and whether Claude will echo this
// write, so a stop for it can wait for that echo. Claude echoes a write as sent, but no slash
// command, and Flux matches no write that carried images (parse-stream-line.ts).
const wrote = (ctx: InterruptState, text: string, images: boolean): void => {
  ended(ctx);
  const echoed = ctx.record.harness === 'claude' && !images && !text.trimStart().startsWith('/');
  ctx.echoable = echoed ? text : null;
};

// The process is gone. A stop never sent is not why.
const exited = (ctx: InterruptState): void => {
  ctx.echoable = null;
  drop(ctx);
};

export const supervisorInterrupt: {
  stop: typeof stop;
  opened: typeof opened;
  sent: typeof sent;
  read: typeof read;
  ended: typeof ended;
  wrote: typeof wrote;
  exited: typeof exited;
} = { stop, opened, sent, read, ended, wrote, exited };

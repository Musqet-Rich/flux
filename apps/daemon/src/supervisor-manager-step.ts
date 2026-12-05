import type { ContextSequence, ManagerSent } from './create-context-sequence.ts';
import { DaemonError } from './daemon-error.ts';
import type { Context } from './supervisor-context.ts';
import { turnProvenance } from './turn-provenance.ts';

// The supervisor's side of a manager's `/compact` (ADR 0042 § 20, create-session-supervisor.ts
// `send`), kept apart to hold the supervisor within its size and import budgets.

// A manager's `/compact` runs only on a session that is not `down`, idle or ended, with nothing
// sent still waiting for a turn (a `/compact` included) and no sequence under way, and that can
// run a compaction step (ADR 0042 § 20); a turn the harness started is waited for. Judged after
// the last await, where the write is logged and sent. Returns the sequence that runs it. A busy
// session's refusal is the one the manager layer keeps the `/compact` for (ADR 0056).
const busy = 'is busy';

const isBusy = (error: unknown): boolean =>
  error instanceof DaemonError && error.code === 'conflict' && error.message.endsWith(busy);

const stepper = (ctx: Context): ContextSequence => {
  const refuse = (why: string): DaemonError =>
    new DaemonError('conflict', `session ${ctx.session} ${why}`);
  if (ctx.sessions.get(ctx.session).down === true) throw refuse('is down');
  const idle = ctx.state === 'idle' || ctx.state === 'ended';
  if (!idle || turnProvenance.hasUnconsumed(ctx) || ctx.sequence?.active() === true) {
    throw refuse(busy);
  }
  if (ctx.sequence === null || !ctx.sequence.managerReady()) throw refuse("can't compact now");
  return ctx.sequence;
};

// The manager's `/compact` runs as its step, or the send fails: nothing could be sent.
const stepped = async (ctx: Context, sent: ManagerSent, run: ContextSequence) => {
  if (await run.managerCompact(sent)) return sent.seq;
  throw new DaemonError('conflict', `session ${ctx.session}: the /compact could not be sent`);
};

export const supervisorManagerStep: {
  stepper: typeof stepper;
  stepped: typeof stepped;
  isBusy: typeof isBusy;
} = {
  stepper,
  stepped,
  isBusy,
};

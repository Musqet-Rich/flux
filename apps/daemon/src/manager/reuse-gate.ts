import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { nudgeTexts } from '../nudge-texts.ts';
import { compactTarget } from './compact-target.ts';
import { managerRefusals } from './manager-refusals.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager-types.ts';

// Builder reuse (ADR 0063 § 13), what a send meets before it reaches the agent. A fresh send is
// refused while the target holds unfinished work, before anything is cleared or unarchived; a
// send of either kind to an archived target unarchives it first (the revive), refused at its
// parent's cap and never for its work. Without the ops (tests that skip them) an archived target
// is refused as before and a fresh send is refused, never cleared unchecked.

type Send = Extract<ManagerRequest, { type: 'session.send' }>;

const refuseUnfinished = async (
  options: ManagerControlOptions,
  target: SessionRecord,
): Promise<void> => {
  const causes =
    options.unfinished === undefined
      ? ['this daemon cannot check its unfinished work']
      : await options.unfinished(target);
  if (causes.length === 0) return;
  throw new DaemonError(
    'conflict',
    `fresh refused for session ${target.session}: ${causes.join('; ')}. Nothing was cleared. Send without fresh to have it finish, or wait until its work is committed and its PRs are merged or closed.`,
  );
};

const revive = async (
  options: ManagerControlOptions,
  target: SessionRecord,
): Promise<SessionRecord> => {
  if (options.unarchiveSession === undefined) {
    throw new DaemonError('bad_params', `session ${target.session} is archived`);
  }
  await options.unarchiveSession(target.session);
  return options.sessions.get(target.session);
};

// The refusals that come before anything changes, in order: a fresh `/compact` (fresh leaves
// nothing to compact), a bare slash command to an archived target (no context to clear or
// compact, so nothing to revive it for), the operator's held write (only the operator drops it,
// ADR 0042 § 20; an archived target's went with the archive), then the unfinished work.
const refuse = async (
  options: ManagerControlOptions,
  request: Send,
  target: SessionRecord,
  clearing: boolean,
): Promise<void> => {
  const fresh = request.fresh === true;
  if (fresh && compactTarget.isCompact(request.text)) {
    throw new DaemonError(
      'bad_params',
      'fresh with /compact compacts nothing: send one or the other',
    );
  }
  if (target.archived && !fresh && nudgeTexts.isCommand(request.text)) {
    throw new DaemonError(
      'bad_params',
      `session ${target.session} is archived: send it a message to revive it, or send with fresh`,
    );
  }
  if ((fresh || clearing) && !target.archived) managerRefusals.operatorHeld(options, target);
  if (fresh) await refuseUnfinished(options, target);
};

export interface Ready {
  // The target as it is now, unarchived if it was archived.
  live: SessionRecord;
  revived: boolean;
  // The clear's marker, for a fresh send or a bare `/clear` (ADR 0034).
  cleared?: { seq: number };
}

// The checks, then the revive, then the clear a fresh send or a bare `/clear` asks for, so the
// text that follows reaches a live agent with the context it should have.
const ready = async (
  options: ManagerControlOptions,
  request: Send,
  target: SessionRecord,
  clearing: boolean,
): Promise<Ready> => {
  await refuse(options, request, target, clearing);
  const live = target.archived ? await revive(options, target) : target;
  const revived = live !== target;
  if (request.fresh !== true && !clearing) return { live, revived };
  const cleared = await options.clearSession(live.session, request.session);
  return { live, revived, cleared };
};

// One value export per file (engineering.md § Code style).
export const reuseGate: { ready: typeof ready } = { ready };

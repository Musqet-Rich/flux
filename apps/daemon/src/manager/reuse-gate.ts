import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { chainScope } from './chain-scope.ts';
import { compactTarget } from './compact-target.ts';
import { managerRefusals } from './manager-refusals.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager-types.ts';
import type { Unfinished } from './unfinished-work.ts';

// Builder reuse (ADR 0063 § 13), what a send meets before it reaches the agent. A fresh send is
// refused while the target is busy or holds unfinished work, before anything is cleared or
// unarchived; a send of either kind to the caller's own archived Builder unarchives it first (the
// revive), refused at its parent's cap and never for its work. Without the ops (tests that skip them) an archived target
// is refused as before and a fresh send is refused, never cleared unchecked.

type Send = Extract<ManagerRequest, { type: 'session.send' }>;

// A turn in flight is work too: clearing would cut it off mid-turn.
const busyCause = (options: ManagerControlOptions, target: SessionRecord): string[] => {
  if (target.archived) return [];
  const state = options.supervisor(target).state();
  return state === 'running' || state === 'waiting_user' ? [`it is ${state}`] : [];
};

const refuseCauses = (target: SessionRecord, causes: string[]): void => {
  if (causes.length === 0) return;
  throw new DaemonError(
    'conflict',
    `fresh refused for session ${target.session}: ${causes.join('; ')}. Nothing was cleared. Send without fresh to have it finish, or wait until it is idle, its work is committed and its PRs are merged or closed.`,
  );
};

// Only its own Builder (§ 13.3): a session that is no manager, under the caller in the tree, or
// opened by it and placed nowhere. Anything else archived stays the operator's to reopen.
const refuseForeign = (caller: string, target: SessionRecord): void => {
  const own = target.parent === caller || (target.parent === undefined && target.opener === caller);
  if (target.manager !== true && own) return;
  throw new DaemonError(
    'bad_params',
    `session ${target.session} is archived, and a send revives only an archived Builder of your own`,
  );
};

const revive = async (
  options: ManagerControlOptions,
  target: SessionRecord,
): Promise<SessionRecord> => {
  await options.unarchiveSession?.(target.session);
  return options.sessions.get(target.session);
};

// The refusals that come before anything changes, in order: a fresh `/compact` (fresh leaves
// nothing to compact), a plain `/clear` or `/compact` to an archived target (no context to clear
// or compact, so nothing to revive it for), one not the caller's own Builder, then the operator's
// held write (only the operator drops it, ADR 0042 § 20; an archived target's went with the archive).
const refuse = (
  options: ManagerControlOptions,
  request: Send,
  target: SessionRecord,
  clearing: boolean,
): void => {
  const fresh = request.fresh === true;
  if (fresh && compactTarget.isCompact(request.text)) {
    throw new DaemonError(
      'bad_params',
      'fresh with /compact compacts nothing: send one or the other',
    );
  }
  if (target.archived && !fresh && (clearing || compactTarget.isCompact(request.text))) {
    throw new DaemonError(
      'bad_params',
      `session ${target.session} is archived: send it a message to revive it, or send with fresh`,
    );
  }
  if (target.archived && options.unarchiveSession === undefined) {
    throw new DaemonError('bad_params', `session ${target.session} is archived`);
  }
  if (target.archived) refuseForeign(request.session, target);
  if ((fresh || clearing) && !target.archived) managerRefusals.operatorHeld(options, target);
};

export interface Ready {
  // The target as it is now, unarchived if it was archived.
  live: SessionRecord;
  revived: boolean;
  // The clear's marker, for a fresh send or a bare `/clear` (ADR 0034).
  cleared?: { seq: number };
  // Who sent each write the clear dropped: writes held while the target compacts (ADR 0042 § 20)
  // never reach a cleared context, so the sender is told rather than left waiting. The
  // operator's never get here (refused above); a manager is named by its session id.
  dropped?: string[];
}

const heldFrom = (options: ManagerControlOptions, session: string): string[] =>
  (options.held?.held(session) ?? []).map((w) =>
    w.sender.kind === 'manager' ? w.sender.manager : w.sender.kind,
  );

// The revive, then the clear a fresh send or a bare `/clear` asks for.
const enter = async (
  options: ManagerControlOptions,
  request: Send,
  target: SessionRecord,
  clearing: boolean,
): Promise<Ready> => {
  const live = target.archived ? await revive(options, target) : target;
  const revived = live !== target;
  if (request.fresh !== true && !clearing) return { live, revived };
  const dropped = heldFrom(options, live.session);
  const wake = revived ? options.settlePrs?.(live.session) : undefined;
  const cleared = await options
    .clearSession(live.session, request.session)
    .catch((error: unknown) => {
      wake?.();
      throw error;
    });
  return { live, revived, cleared, ...(dropped.length > 0 ? { dropped } : {}) };
};

const uncheckable: Unfinished = {
  causes: ['this daemon cannot check its unfinished work'],
  wake: () => {},
};

// A fresh send's unfinished work, then the rest. The check may wait seconds on GitHub, in which
// the target may be given work, archived, reopened or taken up by the operator, so its record is
// read and every refusal made again. The news the check held back is told unless it is cleared.
const enterFresh = async (
  options: ManagerControlOptions,
  request: Send,
  target: SessionRecord,
  clearing: boolean,
): Promise<Ready> => {
  const busy = busyCause(options, target);
  const { causes, wake } =
    (await options.unfinished?.(target, request.session, busy.length > 0)) ?? uncheckable;
  try {
    const now = options.sessions.get(target.session);
    // The caller may have lost it too (ADR 0042 § 2).
    chainScope.refuse(options.sessions, options.sessions.get(request.session), now, request.type);
    refuseCauses(now, [...(busy.length > 0 ? busy : busyCause(options, now)), ...causes]);
    managerRefusals.operatorActive(options, request.session, now, request.type);
    refuse(options, request, now, clearing);
    return await enter(options, request, now, clearing);
  } catch (error) {
    wake();
    throw error;
  }
};

// The checks, then the revive, then the clear, so the text that follows reaches a live agent with
// the context it should have.
const ready = async (
  options: ManagerControlOptions,
  request: Send,
  target: SessionRecord,
  clearing: boolean,
): Promise<Ready> => {
  refuse(options, request, target, clearing);
  const go = request.fresh === true ? enterFresh : enter;
  return go(options, request, target, clearing);
};

// One value export per file (engineering.md § Code style).
export const reuseGate: { ready: typeof ready } = { ready };

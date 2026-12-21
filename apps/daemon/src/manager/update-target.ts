import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { chainScope } from './chain-scope.ts';
import { managerRefusals } from './manager-refusals.ts';
import type { Audit, ManagerControlOptions, ManagerRequest } from './manager-types.ts';

type UpdateRequest = Extract<ManagerRequest, { type: 'session.update' }>;

// `flux_update` (ADR 0063 § 2): a new title, an archive, or both in one call. Every refusal for
// the parts asked for runs before anything changes, so a refused archive leaves the old title.
// The rename goes first, so the archive's audit names the new title. An archive that fails after
// its refusals passed (the agent's close throwing) keeps the new title: that is an error, not a
// refusal, and the caller is told.

// A manager renames only its own children, those directly under it or, for a plain ADR 0025
// manager (whose sessions have an opener but may have no parent), those it opened that sit under
// no one. `opener` never changes, so a session the operator moved under another manager, or a
// chain manager's child moved to Unassigned, is no longer the opener's. A rename touches only the
// label, so no hold or compaction refusal applies, and an archived child may be renamed as the
// operator may. Its audit is the `by` on `session.renamed`, not a `manager.acted` row: that
// event's `action` is a strict enum an older device would refuse.
const refuseRename = (caller: SessionRecord, target: SessionRecord): void => {
  const opened =
    caller.chain !== true && target.parent === undefined && target.opener === caller.session;
  if (target.parent === caller.session || opened) return;
  throw new DaemonError(
    'bad_params',
    `session ${target.session} is not your child: you may rename only sessions directly ` +
      'under you, or, as a plain manager, ones you opened that sit under no one',
  );
};

// An archive is reversible and deletes nothing that cannot come back: a merged worktree it removes
// is re-created from the branch at the unarchive. It is refused while the caller compacts,
// outside a `chain` caller's reach, while the operator holds the target, and while the target
// holds an operator write that only the operator can drop.
const refuseArchive = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  target: SessionRecord,
): void => {
  managerRefusals.inSequence(options, caller, 'session.update');
  chainScope.refuse(options.sessions, caller, target, 'session.update');
  managerRefusals.operatorActive(options, caller.session, target, 'session.update');
  if (target.archived) {
    throw new DaemonError('bad_params', `session ${target.session} is already archived`);
  }
  managerRefusals.operatorHeld(options, target);
};

export const updateTarget = async (
  options: ManagerControlOptions,
  request: UpdateRequest,
  caller: SessionRecord,
  audit: Audit,
): Promise<{ session: string; title?: string; archived?: true }> => {
  if (request.target === request.session) {
    throw new DaemonError('bad_params', 'a manager cannot target its own session');
  }
  const target = options.sessions.get(request.target);
  if (request.title !== undefined) refuseRename(caller, target);
  if (request.archive === true) refuseArchive(options, caller, target);
  const title =
    request.title === undefined
      ? undefined
      : options.renameSession(target.session, request.title, caller.session);
  if (request.archive !== true)
    return {
      session: target.session,
      ...(title === undefined ? {} : { title }),
    };
  await options.archiveSession(target.session, caller.session);
  audit(target.session, 'close', `archived ${title ?? target.title}`);
  return {
    session: target.session,
    ...(title === undefined ? {} : { title }),
    archived: true,
  };
};

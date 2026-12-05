import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager-types.ts';

type RenameRequest = Extract<ManagerRequest, { type: 'session.rename' }>;

// `flux_session_rename`: a manager renames only its own children, those directly under it or,
// for a plain ADR 0025 manager (whose sessions have an opener but may have no parent), those it
// opened that sit under no one. `opener` never changes, so a session the operator moved under
// another manager, or a chain manager's child moved to Unassigned, is no longer the opener's.
// A rename touches only the label, so no hold or compaction refusal applies, and an archived
// child may be renamed as the operator may. The audit is the `by` on `session.renamed`, not a
// `manager.acted` row: that event's `action` is a strict enum an older device would refuse.
export const renameTarget = (
  options: ManagerControlOptions,
  request: RenameRequest,
  target: SessionRecord,
): { renamed: string; title: string } => {
  const caller = options.sessions.get(request.session);
  const opened =
    caller.chain !== true && target.parent === undefined && target.opener === request.session;
  if (target.parent !== request.session && !opened) {
    throw new DaemonError(
      'bad_params',
      `session ${target.session} is not your child: you may rename only sessions directly ` +
        'under you, or, as a plain manager, ones you opened that sit under no one',
    );
  }
  const title = options.renameSession(target.session, request.title, request.session);
  return { renamed: target.session, title };
};

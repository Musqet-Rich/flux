import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions, ManagerRequest } from './manager-types.ts';

type RenameRequest = Extract<ManagerRequest, { type: 'session.rename' }>;

// `flux_session_rename`: a manager renames only its own children, those directly under it or
// those it opened (a plain ADR 0025 manager's sessions have an opener but may have no parent).
// A rename touches only the label, so no hold or compaction refusal applies, and an archived
// child may be renamed as the operator may. The audit is the `by` on `session.renamed`, not a
// `manager.acted` row: that event's `action` is a strict enum an older device would refuse.
export const renameTarget = (
  options: ManagerControlOptions,
  request: RenameRequest,
  target: SessionRecord,
): { renamed: string; title: string } => {
  if (target.parent !== request.session && target.opener !== request.session) {
    throw new DaemonError(
      'bad_params',
      `session ${target.session} is not your child: you may rename only sessions you opened or that sit directly under you`,
    );
  }
  const title = options.renameSession(target.session, request.title, request.session);
  return { renamed: target.session, title };
};

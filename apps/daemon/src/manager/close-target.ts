import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { managerRefusals } from './manager-refusals.ts';
import type { Audit, ManagerControlOptions } from './manager-types.ts';

export const closeTarget = async (
  options: ManagerControlOptions,
  target: SessionRecord,
  audit: Audit,
  caller: string,
): Promise<unknown> => {
  if (target.archived) {
    throw new DaemonError('bad_params', `session ${target.session} is already archived`);
  }
  managerRefusals.operatorHeld(options, target);
  await options.archiveSession(target.session, caller);
  audit(target.session, 'close', `archived ${target.title}`);
  return { archived: target.session };
};

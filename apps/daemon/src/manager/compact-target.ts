import { clipLine } from '../clip-line.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { supervisorManagerStep } from '../supervisor-manager-step.ts';
import { chainScope } from './chain-scope.ts';
import type { CompactRun } from './create-compact-queue.ts';
import type { Audit, ManagerControlOptions } from './manager-types.ts';

// A manager's `/compact` (ADR 0042 § 20, "Acted on by a manager"): a send whose text is exactly
// `/compact`, with an optional focus, is tagged `self`, so it routes nothing and isn't gated. It
// goes only to a Claude session (the harness with that command) that is not `down`; it runs as a
// compaction step once the session is idle, or ended, with nothing waiting, so a write arriving
// during it is held until it ends, and its failure pushes nothing, since the manager reads
// `compactedAt`. Sent to a busy session it is kept and run at the session's next quiet moment, a
// later one replacing it (ADR 0056, create-compact-queue.ts). The operator's `/compact` stays an
// ordinary send.

const isCompact = (text: string): boolean => /^\/compact(?:\s|$)/u.test(text.trim());

const compactTo = async (
  options: ManagerControlOptions,
  request: { session: string; text: string },
  target: SessionRecord,
  audit: Audit,
): Promise<{ seq: number } | { queued: 'compact' }> => {
  const { session } = target;
  const { text } = request;
  if (target.harness !== 'claude') {
    throw new DaemonError(
      'conflict',
      `session ${session} runs ${target.harness}, which has no /compact`,
    );
  }
  if (target.down === true) throw new DaemonError('conflict', `session ${session} is down`);
  const compact = text.trim();
  try {
    const seq = await options.supervisor(target).managerCompact(compact, request.session);
    options.compacts?.drop(session);
    audit(session, 'send', clipLine(text));
    return { seq };
  } catch (error) {
    const { compacts } = options;
    if (compacts === undefined || !supervisorManagerStep.isBusy(error)) throw error;
    compacts.queue(session, retry(options, session, { compact, manager: request.session }));
    audit(session, 'send', clipLine(text));
    return { queued: 'compact' };
  }
};

// The kept `/compact` tried again (create-compact-queue.ts): read afresh, as the rows may have
// changed. It waits while the operator holds the session (ADR 0042 § 5), and is dropped once the
// manager could no longer send it: archived, no longer a manager, or the session out of its reach.
const retry =
  (
    options: ManagerControlOptions,
    session: string,
    sent: { compact: string; manager: string },
  ): CompactRun =>
  async () => {
    const target = options.sessions.get(session);
    if (target.archived) throw new DaemonError('conflict', `session ${session} is archived`);
    const caller = options.sessions.get(sent.manager);
    if (caller.archived || caller.manager !== true) {
      throw new DaemonError('conflict', `session ${sent.manager} can no longer manage ${session}`);
    }
    chainScope.refuse(options.sessions, caller, target, 'session.send');
    if ((options.holds?.kind(session) ?? null) !== null) return false;
    try {
      await options.supervisor(target).managerCompact(sent.compact, sent.manager);
      return true;
    } catch (error) {
      if (supervisorManagerStep.isBusy(error)) return false;
      throw error;
    }
  };

export const compactTarget: { isCompact: typeof isCompact; compactTo: typeof compactTo } = {
  isCompact,
  compactTo,
};

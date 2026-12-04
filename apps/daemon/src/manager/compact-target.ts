import { clipLine } from '../clip-line.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { Audit, ManagerControlOptions } from './manager-types.ts';

// A manager's `/compact` (ADR 0042 § 20, "Acted on by a manager"): a send whose text is exactly
// `/compact`, with an optional focus, is tagged `self`, so it routes nothing and isn't gated. It
// goes only to a Claude session (the harness with that command) that is idle, or ended and not
// `down`, with nothing waiting; it is sent as a compaction step, so a write arriving during it is
// held until it ends, and its failure pushes nothing, since the manager reads `compactedAt`. The
// operator's `/compact` stays an ordinary send.

const isCompact = (text: string): boolean => /^\/compact(?:\s|$)/u.test(text.trim());

const compactTo = async (
  options: ManagerControlOptions,
  request: { session: string; text: string },
  target: SessionRecord,
  audit: Audit,
): Promise<{ seq: number }> => {
  const { session } = target;
  const { text } = request;
  if (target.harness !== 'claude') {
    throw new DaemonError(
      'conflict',
      `session ${session} runs ${target.harness}, which has no /compact`,
    );
  }
  if (target.down === true) throw new DaemonError('conflict', `session ${session} is down`);
  const seq = await options.supervisor(target).managerCompact(text.trim(), request.session);
  audit(session, 'send', clipLine(text));
  return { seq };
};

export const compactTarget: { isCompact: typeof isCompact; compactTo: typeof compactTo } = {
  isCompact,
  compactTo,
};

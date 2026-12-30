import { sessionRows } from '../answers/session-rows.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { SessionRunner } from '../session/session-runner.ts';
import { whyWorktreeStays } from '../session/why-worktree-stays.ts';
import { writeEntries } from '../session/write-entries.ts';
import { whyWorktreeKept } from './why-worktree-kept.ts';

type Runner = Pick<SessionRunner, 'letGo' | 'isOver' | 'removing' | 'removeWorktree'>;

interface Closing {
  readonly session: string;
  // The id of the command, which gets its result here.
  readonly command: string;
  // Nothing if this box has no agent of that kind. Then none runs either.
  readonly runner: Runner | undefined;
}

// Removes it, if that is due. Gives back why it stays, or nothing if it is gone.
const removeWorktree = async (
  parts: SessionParts,
  session: string,
  runner: Runner | undefined,
): Promise<string | undefined> => {
  const log = sessionLog(parts, session);
  // It may have been found due already, by the look for all of them.
  await runner?.removing;
  if (!whyWorktreeStays.had(log)) return undefined;
  const [row] = sessionRows(parts.log, session);
  const kept = row && whyWorktreeKept.why(parts, row);
  if (kept !== undefined) return kept;
  const { promise, resolve } = Promise.withResolvers<string | undefined>();
  const step = runner?.removeWorktree({ isSettled: true, told: resolve });
  // A message may have come since.
  if (!step)
    return (
      whyWorktreeStays.why(parts, log, { isSettled: true }) ?? 'This box cannot remove it now.'
    );
  step.after();
  return promise;
};

// What is left to do once a session is closed by its manager (6-director, 3.4): its agent ends, with all
// that it had left running, and its worktree goes by the rules for one that is settled by hand. Then the
// manager hears what came of that. A fluxd that ends meanwhile leaves the session closed, and the next one
// ends what is left of the agent. Never rejects.
export const closeSession = async (
  parts: SessionParts,
  { session, command, runner }: Closing,
): Promise<void> => {
  // Asked anew each time, as it may end while something is waited for.
  const isOver = (): boolean => runner?.isOver === true;
  try {
    const isWithWorktree = whyWorktreeStays.had(sessionLog(parts, session)) !== undefined;
    await runner?.letGo();
    if (isOver()) return;
    const why = isWithWorktree ? await removeWorktree(parts, session, runner) : undefined;
    if (isOver()) return;
    const worktree = isWithWorktree ? { removed: why === undefined, why: why ?? null } : null;
    const body = { id: command, state: 'done', code: null, answer: { worktree } } as const;
    writeEntries(parts, [{ kind: 'command.result', body }]);
  } catch (error) {
    parts.trouble(error);
  }
};

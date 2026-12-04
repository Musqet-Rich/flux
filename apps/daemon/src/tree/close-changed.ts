import type { HandlerContext } from '../handler-context.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';

// Closes the agent of each session whose `chain` flag a tree call changed, as `sessions.restart`
// does (ADR 0042 § 1). The change is already saved, so a close that fails is logged rather than
// returned: the caller still answers with what it moved, and the next send respawns the agent.
export const closeChanged = async (ctx: HandlerContext, sessions: string[]): Promise<void> => {
  await Promise.all(
    sessions.map((session) =>
      sessionLifecycle.restart(ctx, { session }).catch((error: unknown) => {
        console.error(
          `flux daemon: session ${session}: closing after a chain change failed: ${String(error)}`,
        );
      }),
    ),
  );
};

import type { SelfUpdate } from '../self-update-marker.ts';
import { updateTexts } from './update-texts.ts';

// After a self-update's restart (ADR 0048): each session the marker names (its agent process was
// alive when the update stopped it) is sent one message as the box, saying what changed and what
// was stopped, so it re-arms what it needs and carries on. A `self` write: it counts as no
// operator message and its turn routes nothing (ADR 0042 § 4), so a session whose stopped turn was
// its manager's, which the start left a `restarted` entry for (§ 12, `routed`), is told to leave
// that work to its manager instead of resuming it: done in a `self` turn it would never be
// reported, and the manager would send it again. A session gone or archived since is skipped; a
// send that fails loses that one message, logged, never the start.

export interface TellDeps {
  // The running version, which the update installed.
  version: string;
  send: (session: string, text: string) => Promise<unknown>;
  // The sessions this start left a manager's `restarted` entry for.
  routed: ReadonlySet<string>;
  // An agent-facing section appended to every message (a "what's new" note).
  extra?: string;
}

export const tellUpdated = async (updated: SelfUpdate, deps: TellDeps): Promise<void> => {
  const versions = { from: updated.from, to: deps.version };
  await Promise.all(
    updated.sessions.map(async (stopped) => {
      const routed = deps.routed.has(stopped.session);
      const text = updateTexts.restarted(versions, stopped, routed, deps.extra);
      try {
        await deps.send(stopped.session, text);
      } catch (error) {
        console.error(
          `flux daemon: session ${stopped.session}: update message not sent: ${String(error)}`,
        );
      }
    }),
  );
};

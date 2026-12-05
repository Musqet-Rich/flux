import type { SelfUpdate } from '../self-update-marker.ts';
import { updateTexts } from './update-texts.ts';

// After a self-update's restart (ADR 0048): each session the marker names (it was running,
// asking, had a task open, or was warned) is sent one message as the box, saying what changed and
// what was stopped, so it re-arms what it needs and carries on. A `self` write: it counts as no
// operator message and its turn routes nothing (ADR 0042 § 4). A session gone or archived since is
// skipped; a send that fails loses that one message, logged, never the start.

export interface TellDeps {
  // The running version, which the update installed.
  version: string;
  send: (session: string, text: string) => Promise<unknown>;
  // An agent-facing section appended to every message (a "what's new" note).
  extra?: string;
}

export const tellUpdated = async (updated: SelfUpdate, deps: TellDeps): Promise<void> => {
  const versions = { from: updated.from, to: deps.version };
  await Promise.all(
    updated.sessions.map(async (stopped) => {
      const text = updateTexts.restarted(versions, stopped, deps.extra);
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

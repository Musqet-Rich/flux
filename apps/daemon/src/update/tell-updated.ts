import type { Told } from '../delivery/restart-entries.ts';
import type { WhatsNewSection } from '../help/whats-new.ts';
import { whatsNew } from '../help/whats-new.ts';
import { whatsNewNotes } from '../help/whats-new-notes.ts';
import type { SelfUpdate } from '../self-update-marker.ts';
import { updateTexts } from './update-texts.ts';

// After a self-update's restart (ADR 0048): each session the marker names (its agent process was
// alive when the update stopped it) is sent one message as the box, saying what changed and what
// was stopped, so it re-arms what it needs and carries on. A child whose manager was told it
// resumes by itself (`told.resuming`, ADR 0042 § 12) gets it as an `update` write: that turn's end
// reaches the manager. Any other gets a `self` write, whose turn routes nothing (§ 4). A session
// whose stopped turn was its manager's, which the start left a `restarted` entry for
// (`told.restarted`), is told to leave that work to its manager instead of resuming it, since the
// manager will send it again. A session gone or archived since is skipped; a
// send that fails loses that one message, logged, never the start. Each message ends with a short
// note of what is new since the version it replaced (ADR 0051).

export interface TellDeps {
  // The running version, which the update installed.
  version: string;
  send: (session: string, text: string, from: 'other' | 'update') => Promise<unknown>;
  // The children this start told a manager of.
  told: Told | undefined;
  // The what's-new source the note comes from; the bundled one unless a test gives its own.
  notes?: readonly WhatsNewSection[];
}

export const tellUpdated = async (updated: SelfUpdate, deps: TellDeps): Promise<void> => {
  const versions = { from: updated.from, to: deps.version };
  const extra = whatsNewNotes.since(updated.from, deps.version, deps.notes ?? whatsNew);
  await Promise.all(
    updated.sessions.map(async (stopped) => {
      const { session } = stopped;
      const reports = deps.told?.resuming.includes(session) === true;
      const then =
        deps.told?.restarted.includes(session) === true ? 'wait' : reports ? 'report' : 'resume';
      const text = updateTexts.restarted(versions, stopped, then, extra);
      try {
        await deps.send(session, text, reports ? 'update' : 'other');
      } catch (error) {
        console.error(`flux daemon: session ${session}: update message not sent: ${String(error)}`);
      }
    }),
  );
};

import type { SessionSummary } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';

// § 4's quiet test (ADR 0042), for one session and for a `chain` manager's subtree, and § 6's
// "nothing due" for a manager's own inbox. A session is quiet when it is neither running nor
// waiting on an ask, is under no send hold, and has no open background task that still counts
// (open-tasks.ts). A manager's subtree is quiet when every descendant is, and no descendant
// manager has a waking entry queued. The hold is S2-14's: until then `held` answers false. Due
// digest flushes (G13) join "nothing due" with S2-13's second part.

// What the quiet test reads beyond a session's state.
export interface QuietProbe {
  held: (session: string) => boolean;
  tasks: (session: string) => boolean;
}

const busy = (s: SessionSummary): boolean => s.state === 'running' || s.state === 'waiting_user';

const active = (s: SessionSummary, probe: QuietProbe): boolean =>
  busy(s) || probe.held(s.session) || probe.tasks(s.session);

const descendants = (tree: TreeIndex, session: string): SessionSummary[] => {
  const seen = new Set([session]);
  const found: SessionSummary[] = [];
  const walk = (id: string): void => {
    for (const child of tree.liveChildren(id)) {
      if (seen.has(child.session)) continue;
      seen.add(child.session);
      found.push(child);
      walk(child.session);
    }
  };
  walk(session);
  return found;
};

const wakingQueued = (inbox: InboxStore, manager: string): boolean =>
  inbox.entries(manager, ['queued']).some((e) => e.waking);

const quiet = (tree: TreeIndex, inbox: InboxStore, session: string, probe: QuietProbe): boolean =>
  descendants(tree, session).every(
    (d) => !active(d, probe) && !(d.chain === true && wakingQueued(inbox, d.session)),
  );

// No waking entry queued or in flight, and no digest in flight.
const nothingDue = (inbox: InboxStore, manager: string): boolean =>
  inbox.entries(manager, ['queued', 'in_flight']).every((e) => !e.waking && e.state === 'queued');

export const subtreeQuiet: {
  quiet: typeof quiet;
  active: typeof active;
  nothingDue: typeof nothingDue;
} = { quiet, active, nothingDue };

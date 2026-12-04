import type { SessionSummary } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';

// § 4's quiet test for a `chain` manager's subtree, and § 6's "nothing due" for its own inbox
// (ADR 0042), as far as the daemon tracks them today: a descendant is quiet when it is neither
// running nor waiting on an ask, and, for a manager, has no waking entry queued. Holds (S2-14),
// open background tasks and digest flushes (S2-13) join the test with their slices.

const busy = (s: SessionSummary): boolean => s.state === 'running' || s.state === 'waiting_user';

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

const quiet = (tree: TreeIndex, inbox: InboxStore, session: string): boolean =>
  descendants(tree, session).every(
    (d) => !busy(d) && !(d.chain === true && wakingQueued(inbox, d.session)),
  );

// No waking entry queued or in flight, and no digest in flight.
const nothingDue = (inbox: InboxStore, manager: string): boolean =>
  inbox.entries(manager, ['queued', 'in_flight']).every((e) => !e.waking && e.state === 'queued');

export const subtreeQuiet: { quiet: typeof quiet; nothingDue: typeof nothingDue } = {
  quiet,
  nothingDue,
};

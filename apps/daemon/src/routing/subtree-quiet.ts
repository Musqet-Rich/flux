import type { SessionSummary } from '@flux/protocol';

import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { DigestFlushOptions } from './digest-flush.ts';
import { digestFlush } from './digest-flush.ts';

// § 4's quiet test (ADR 0042), for one session and for a `chain` manager's subtree, and § 6's
// "nothing due" for a manager's own inbox. A session is quiet when it is neither running nor
// waiting on an ask, is under no send hold, and has no open background task that still counts
// (open-tasks.ts). A manager's subtree is quiet when every descendant is, and no descendant
// manager has a waking entry queued, or (given `flush`) a digest flush due, which wakes it as
// surely. The hold is S2-14's: until then `held` answers false. A digest flush that has become
// due (digest-flush.ts) counts as due (slice gap G13).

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

export interface QuietExtra {
  // A descendant whose turn is ending now, still `running` in the store: not busy.
  ending?: string;
  // What § 6's digest flush reads: a descendant manager with a flush due is not quiet.
  flush?: DigestFlushOptions;
}

const due = (inbox: InboxStore, d: SessionSummary, flush: DigestFlushOptions | undefined) =>
  d.chain === true &&
  (wakingQueued(inbox, d.session) || (flush !== undefined && digestFlush(flush).due(d.session)));

const quiet = (
  tree: TreeIndex,
  inbox: InboxStore,
  session: string,
  probe: QuietProbe,
  extra: QuietExtra = {},
): boolean =>
  descendants(tree, session).every(
    (d) =>
      !active(d.session === extra.ending ? { ...d, state: 'idle' } : d, probe) &&
      !due(inbox, d, extra.flush),
  );

// No waking entry queued or in flight, no digest in flight, and no digest flush due.
const nothingDue = (o: DigestFlushOptions, manager: string): boolean =>
  o.inbox
    .entries(manager, ['queued', 'in_flight'])
    .every((e) => !e.waking && e.state === 'queued') && !digestFlush(o).due(manager);

export const subtreeQuiet: {
  quiet: typeof quiet;
  active: typeof active;
  nothingDue: typeof nothingDue;
} = { quiet, active, nothingDue };

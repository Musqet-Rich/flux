import type { ReportStore } from '../chain-floor/create-report-store.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { InboxEntry } from './inbox-entry.ts';

// § 6's digest flush (ADR 0042): when a `chain` manager's queued digest entries go to it on their
// own, rather than riding along with its next delivery. A flush is due when:
// - a batch finishes: a `batch` digest entry's batch (the tag its child's `batch` send carried,
//   chain-floor/create-report-store.ts) has no child `running` or holding an open ask;
// - a `batch` digest entry ages out: the oldest queued one arrived 60 minutes ago;
// - storm-demoted entries wait after their window ended (§ 11, delivery's storms, `stormDue`);
// - a general's progress entry was marked due, its holder's whole subtree having gone quiet
//   through a turn that wasn't `operator`-only (route-turn.ts). Progress never flushes by age.
// Notes, and entries raised by an operator action, are neither: they only ride along. Delivery
// (create-delivery.ts) starts a wake for a due flush as for a waking entry, and § 6's "nothing
// due" in a manager's own inbox counts one (subtree-quiet.ts, slice gap G13). Stateless: it reads
// the stores each time, so a restart loses nothing.

export interface DigestFlush {
  // A flush has become due in the manager's inbox.
  due: (manager: string) => boolean;
  // When its oldest queued `batch` digest entry ages out; null when none waits.
  agesAt: (manager: string) => number | null;
}

export interface DigestFlushOptions {
  tree: () => TreeIndex;
  inbox: Pick<InboxStore, 'entries'>;
  reports: Pick<ReportStore, 'batchChildren'>;
  now: () => number;
  // § 11's storm-demoted entries whose window has ended (delivery's storms): due too.
  stormDue?: (manager: string) => boolean;
}

const ageMs = 60 * 60_000;

const batched = (o: DigestFlushOptions, manager: string): InboxEntry[] =>
  o.inbox.entries(manager, ['queued']).filter((e) => !e.waking && e.batch !== null);

const busy = (tree: TreeIndex, session: string): boolean => {
  const state = tree.get(session)?.state;
  return state === 'running' || state === 'waiting_user';
};

// The entry's batch has finished: no child of it, the entry's own included, is busy.
const finished = (o: DigestFlushOptions, tree: TreeIndex, e: InboxEntry): boolean =>
  [e.child, ...o.reports.batchChildren(e.manager, e.batch ?? 0)].every((s) => !busy(tree, s));

const agesAt = (o: DigestFlushOptions, manager: string): number | null => {
  const times = batched(o, manager).map((e) => Date.parse(e.arrivedAt));
  return times.length === 0 ? null : Math.min(...times) + ageMs;
};

const due = (o: DigestFlushOptions, manager: string): boolean => {
  if (o.stormDue?.(manager) === true) return true;
  const queued = o.inbox.entries(manager, ['queued']);
  if (queued.some((e) => e.progress === 'due')) return true;
  const aged = agesAt(o, manager);
  if (aged === null) return false;
  if (aged <= o.now()) return true;
  const tree = o.tree();
  return batched(o, manager).some((e) => finished(o, tree, e));
};

export const digestFlush = (o: DigestFlushOptions): DigestFlush => ({
  due: (manager) => due(o, manager),
  agesAt: (manager) => agesAt(o, manager),
});

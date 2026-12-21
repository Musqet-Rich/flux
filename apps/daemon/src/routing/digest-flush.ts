import type { InboxStore } from './create-inbox-store.ts';
import type { InboxEntry } from './inbox-entry.ts';

// § 6's digest flush (ADR 0042, as ADR 0063 § 5.1 amends it): when a `chain` manager's queued
// digest entries go to it on their own, rather than riding along with its next delivery. A flush
// is due when:
// - a turn's digest report ages out: the oldest queued one (`info`, `done`, `needs`, `blocked`,
//   `stopped`), or a digest note from an `operator`-only turn (route-drafts.ts, which marks it
//   progress), arrived 60 minutes ago;
// - storm-demoted entries wait after their window ended (§ 11, delivery's storms, `stormDue`);
// - a progress entry (a general's, or that operator-only note) was marked due, its holder's whole
//   subtree having gone quiet through a turn that wasn't `operator`-only (route-turn.ts).
// Other notes, an older build's `idle` and `restarted` entries never age out: they only ride
// along. Delivery (create-delivery.ts) starts a wake for a due flush as for a waking entry, and a
// due flush below keeps a subtree from being quiet (subtree-quiet.ts, slice gap G13). Stateless:
// it reads the stores each time, so a restart loses nothing.

export interface DigestFlush {
  // A flush has become due in the manager's inbox.
  due: (manager: string) => boolean;
  // When its oldest queued digest report ages out; null when none waits.
  agesAt: (manager: string) => number | null;
}

export interface DigestFlushOptions {
  inbox: Pick<InboxStore, 'entries'>;
  now: () => number;
  // § 11's storm-demoted entries whose window has ended (delivery's storms): due too.
  stormDue?: (manager: string) => boolean;
}

const ageMs = 60 * 60_000;

const reports: ReadonlySet<string> = new Set(['info', 'done', 'needs', 'blocked', 'stopped']);

const aging = (o: DigestFlushOptions, manager: string): InboxEntry[] =>
  o.inbox
    .entries(manager, ['queued'])
    .filter((e) => !e.waking && (reports.has(e.kind) || e.progress !== null));

const agesAt = (o: DigestFlushOptions, manager: string): number | null => {
  const times = aging(o, manager).map((e) => Date.parse(e.arrivedAt));
  return times.length === 0 ? null : Math.min(...times) + ageMs;
};

const due = (o: DigestFlushOptions, manager: string): boolean => {
  if (o.stormDue?.(manager) === true) return true;
  const queued = o.inbox.entries(manager, ['queued']);
  if (queued.some((e) => e.progress === 'due')) return true;
  const aged = agesAt(o, manager);
  return aged !== null && aged <= o.now();
};

export const digestFlush = (o: DigestFlushOptions): DigestFlush => ({
  due: (manager) => due(o, manager),
  agesAt: (manager) => agesAt(o, manager),
});

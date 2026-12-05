import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import type { StormTimer } from './storm-breaker.ts';

// A child looping or flailing (ADR 0042 § 11): within a rolling 60 minutes, more than 20 waking
// entries from it delivered (asks included), or 3 consecutive entries from it identical (same
// kind and line; notes, which the daemon writes, are not the child's and are skipped). For the
// 60 minutes after the trip its asks go straight to the phone, its other waking entries drop to
// digest, its parent gets one note and the phone one `storm` push (create-storms.ts). When the
// window ends, the entries it demoted flush. Copies to several managers share an entry id, so
// each id counts once. Memory only: rebuilding the counts after a restart is S2-17's.

export interface ChildDeps {
  inbox: InboxStore;
  now: () => number;
  schedule: (run: () => void, ms: number) => StormTimer;
  // A storm began for `child`, for the reason given.
  tripped: (child: string, why: string) => void;
  // An ask of a child in a storm goes to the phone.
  escalate: (entry: InboxEntry) => void;
  // The window ended: these managers hold entries it demoted, which flush now.
  ended: (managers: string[]) => void;
}

export interface StormChild {
  // An entry about `child` went to `manager`'s inbox (its `routed` event).
  routed: (child: string, manager: string, entryId: string) => void;
  // A wake turn delivered these entries.
  delivered: (entries: readonly InboxEntry[]) => void;
  stop: () => void;
}

interface Seen {
  id: string;
  key: string;
  at: number;
}

interface Child {
  delivered: Seen[];
  recent: Seen[];
  timer: StormTimer | null;
  demoted: Set<string>;
}

const windowMs = 60 * 60_000;
const deliveredLimit = 20;
const identical = 3;
const notes = new Set(['context-high', 'write.dropped', 'note']);

// `list` with `seen` added, unless its id is already there, and only what is inside the window.
const counted = (list: readonly Seen[], seen: Seen): Seen[] =>
  list.some((s) => s.id === seen.id)
    ? list.filter((s) => s.at > seen.at - windowMs)
    : [...list.filter((s) => s.at > seen.at - windowMs), seen];

const sameKey = (list: readonly Seen[]): boolean =>
  list.length === identical && list.every((s) => s.key === list[0]?.key);

const fresh = (): Child => ({ delivered: [], recent: [], timer: null, demoted: new Set() });

// In a storm: its queued asks go to the phone, its other waking entries to digest.
const act = (d: ChildDeps, child: string, c: Child): void => {
  for (const e of d.inbox.about(child)) {
    if (e.state === 'queued' && e.kind === 'ask') d.escalate(e);
  }
  for (const e of d.inbox.demote(child)) c.demoted.add(e.manager);
};

// The window ended: the managers holding entries it demoted flush them.
const end = (d: ChildDeps, c: Child): void => {
  c.timer = null;
  const managers = [...c.demoted];
  c.demoted.clear();
  if (managers.length > 0) d.ended(managers);
};

const trip = (d: ChildDeps, child: string, c: Child, why: string): void => {
  c.delivered = [];
  c.recent = [];
  c.timer = d.schedule(() => {
    end(d, c);
  }, windowMs);
  act(d, child, c);
  d.tripped(child, why);
};

const routed = (d: ChildDeps, c: Child, child: string, entry: InboxEntry): void => {
  if (c.timer !== null) {
    act(d, child, c);
    return;
  }
  const seen = { id: entry.id, key: `${entry.kind}\n${entry.text}`, at: d.now() };
  c.recent = counted(c.recent, seen).slice(-identical);
  if (sameKey(c.recent)) trip(d, child, c, `${String(identical)} identical entries in a row`);
};

export const stormChild = (d: ChildDeps): StormChild => {
  const children = new Map<string, Child>();
  const childOf = (child: string): Child => {
    const found = children.get(child) ?? fresh();
    children.set(child, found);
    return found;
  };
  return {
    routed: (child, manager, entryId) => {
      const entry = d.inbox.find(manager, entryId);
      if (entry !== null && !notes.has(entry.kind)) routed(d, childOf(child), child, entry);
    },
    delivered: (entries) => {
      for (const e of entries) {
        const c = childOf(e.child);
        if (!e.waking || c.timer !== null) continue;
        c.delivered = counted(c.delivered, { id: e.id, key: '', at: d.now() });
        if (c.delivered.length > deliveredLimit) {
          trip(d, e.child, c, `over ${String(deliveredLimit)} waking entries delivered in an hour`);
        }
      }
    },
    stop: () => {
      for (const c of children.values()) c.timer?.cancel();
    },
  };
};

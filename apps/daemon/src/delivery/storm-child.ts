import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { upKinds } from '../routing/up-kinds.ts';
import type { StormTimer } from './storm-breaker.ts';
import type { Seen } from './storm-rebuild.ts';
import { stormRebuild } from './storm-rebuild.ts';

// A child looping or flailing (ADR 0042 § 11): within a rolling 60 minutes, more than 20 waking
// entries from it delivered (asks included), or 3 consecutive waking entries from it identical
// (same kind and line; notes, which the daemon writes, are not the child's and are skipped, and so
// are quiet entries bound for the digest, such as a monitor's same "no change" info each tick,
// which cost its manager nothing). A `stuck` or `paused` entry (up-kinds.ts) is the
// daemon's too, a need gone up a chain: never counted, never demoted. For the
// 60 minutes after the trip its asks go straight to the phone, its other waking entries drop to
// digest (again whenever a wake turn sends one back to `queued`), its parent gets one note and the
// phone one `storm` push (create-storms.ts). When the window ends, the entries it demoted flush:
// a manager is due while one of them is still queued in its inbox, wherever it has moved, and
// stops being due once each has been delivered, dropped or superseded. Copies to several managers
// share an entry id, so each id counts once. Kept in memory, and rebuilt from the inbox at a start
// (`resume`, storm-rebuild.ts), a storm still on included.

export interface ChildDeps {
  inbox: InboxStore;
  now: () => number;
  schedule: (run: () => void, ms: number) => StormTimer;
  // A storm began for `child`, for the reason given.
  tripped: (child: string, why: string) => void;
  // Asks of a child in a storm go to the phone: every copy leaves its inbox, and an id not in
  // `pushed` (copies of one ask share an id) is pushed and added to it.
  asks: (entries: InboxEntry[], pushed: Set<string>) => void;
  // The window ended: these managers hold entries it demoted, which flush now.
  ended: (managers: string[]) => void;
}

export interface StormChild {
  // An entry about `child` went to `manager`'s inbox (its `routed` event).
  routed: (child: string, manager: string, entryId: string) => void;
  // A wake turn settled, delivering these entries. Entries it sent back to `queued` are demoted
  // again for a child in a storm whatever routing is; `live` (routing on) counts the delivered.
  settled: (delivered: readonly InboxEntry[], live: boolean) => void;
  // Entries a storm demoted wait queued in the manager's inbox after their window ended.
  flushDue: (manager: string) => boolean;
  // The child was archived or detached: its storm and its flush go.
  forget: (child: string) => void;
  // After a start: each child's counts and storm, rebuilt from these managers' inboxes.
  resume: (managers: readonly string[]) => void;
  stop: () => void;
}

interface Child {
  delivered: Seen[];
  recent: Seen[];
  timer: StormTimer | null;
  // The ids of the entries this storm demoted, and of the asks it pushed to the phone.
  demoted: Set<string>;
  pushed: Set<string>;
}

interface State {
  d: ChildDeps;
  children: Map<string, Child>;
  // Demoted entries whose window has ended, by id, to their child.
  flush: Map<string, string>;
}

const windowMs = 60 * 60_000;
const deliveredLimit = 20;
const identical = 3;
const notes = new Set(['context-high', 'write.dropped', 'note', ...upKinds]);

// `list` with `seen` added, unless its id is already there, and only what is inside the window.
const counted = (list: readonly Seen[], seen: Seen): Seen[] =>
  list.some((s) => s.id === seen.id)
    ? list.filter((s) => s.at > seen.at - windowMs)
    : [...list.filter((s) => s.at > seen.at - windowMs), seen];

const sameKey = (list: readonly Seen[]): boolean =>
  list.length === identical && list.every((s) => s.key === list[0]?.key);

const childOf = (s: State, child: string): Child => {
  const found = s.children.get(child) ?? {
    delivered: [],
    recent: [],
    timer: null,
    demoted: new Set<string>(),
    pushed: new Set<string>(),
  };
  s.children.set(child, found);
  return found;
};

// In a storm: its queued asks go to the phone, its other waking entries to digest.
const act = (d: ChildDeps, child: string, c: Child): void => {
  const asks = d.inbox.about(child).filter((e) => e.state === 'queued' && e.kind === 'ask');
  d.asks(asks, c.pushed);
  for (const e of d.inbox.demote(child)) c.demoted.add(e.id);
};

// The window ended: what it demoted flushes from the inboxes it is queued in now.
const end = (s: State, child: string, c: Child): void => {
  c.timer = null;
  for (const id of c.demoted) s.flush.set(id, child);
  c.demoted.clear();
  c.pushed.clear();
  if (c.delivered.length === 0 && c.recent.length === 0) s.children.delete(child);
  const queued = s.d.inbox.about(child).filter((e) => e.state === 'queued' && s.flush.has(e.id));
  const managers = [...new Set(queued.map((e) => e.manager))];
  if (managers.length > 0) s.d.ended(managers);
};

const trip = (s: State, child: string, c: Child, why: string): void => {
  c.delivered = [];
  c.recent = [];
  c.timer = s.d.schedule(() => {
    end(s, child, c);
  }, windowMs);
  act(s.d, child, c);
  s.d.tripped(child, why);
};

const routed = (s: State, child: string, entry: InboxEntry): void => {
  const c = childOf(s, child);
  if (c.timer !== null) {
    act(s.d, child, c);
    return;
  }
  if (!entry.waking) return;
  const seen = { id: entry.id, key: `${entry.kind}\n${entry.text}`, at: s.d.now() };
  c.recent = counted(c.recent, seen).slice(-identical);
  if (sameKey(c.recent)) trip(s, child, c, `${String(identical)} identical entries in a row`);
};

const count = (s: State, delivered: readonly InboxEntry[]): void => {
  for (const e of delivered) {
    const c = childOf(s, e.child);
    if (!e.waking || upKinds.has(e.kind) || c.timer !== null) continue;
    c.delivered = counted(c.delivered, { id: e.id, key: '', at: s.d.now() });
    if (c.delivered.length > deliveredLimit) {
      trip(s, e.child, c, `over ${String(deliveredLimit)} waking entries delivered in an hour`);
    }
  }
};

// A flush mark lasts while some copy of its entry is still open (queued, or in flight on a wake
// that may yet fail); a record with no storm and nothing inside the window goes.
const prune = (s: State): void => {
  for (const child of new Set(s.flush.values())) {
    const open = new Set(s.d.inbox.about(child).map((e) => e.id));
    for (const [id, of] of s.flush) if (of === child && !open.has(id)) s.flush.delete(id);
  }
  const since = s.d.now() - windowMs;
  for (const [child, c] of s.children) {
    const inside = [...c.delivered, ...c.recent].some((x) => x.at > since);
    if (c.timer === null && !inside) s.children.delete(child);
  }
};

const forget = (s: State, child: string): void => {
  s.children.get(child)?.timer?.cancel();
  s.children.delete(child);
  for (const [id, of] of s.flush) if (of === child) s.flush.delete(id);
};

const all = ['queued', 'in_flight', 'delivered', 'escalated', 'superseded', 'dropped'] as const;

// A storm still on goes on for the rest of its hour, without a second note or push.
const resume = (s: State, managers: readonly string[]): void => {
  const t = s.d.now();
  const entries = managers.flatMap((m) => s.d.inbox.entries(m, all));
  for (const r of stormRebuild.rebuild(entries, t)) {
    const c = childOf(s, r.child);
    c.delivered = r.delivered;
    c.recent = r.recent;
    if (r.stormAt === null || c.timer !== null) continue;
    for (const id of r.demoted) c.demoted.add(id);
    c.timer = s.d.schedule(
      () => {
        end(s, r.child, c);
      },
      r.stormAt + windowMs - t,
    );
  }
};

export const stormChild = (d: ChildDeps): StormChild => {
  const s: State = { d, children: new Map(), flush: new Map() };
  return {
    routed: (child, manager, entryId) => {
      const entry = d.inbox.find(manager, entryId);
      if (entry !== null && !notes.has(entry.kind)) routed(s, child, entry);
    },
    settled: (delivered, live) => {
      prune(s);
      for (const [child, c] of s.children) if (c.timer !== null) act(d, child, c);
      if (live) count(s, delivered);
    },
    flushDue: (manager) =>
      d.inbox.entries(manager, ['queued']).some((e) => s.flush.get(e.id) === e.child),
    forget: (child) => {
      forget(s, child);
    },
    resume: (managers) => {
      resume(s, managers);
    },
    stop: () => {
      for (const c of s.children.values()) c.timer?.cancel();
    },
  };
};

import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import type { FluxEvent, KnownEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { InboxEntry, NewEntry } from '../routing/inbox-entry.ts';
import { routePlan } from '../routing/route-plan.ts';
import { unrouteContext } from '../routing/unroute-context.ts';
import { treeIndex } from '../tree/tree-index.ts';

// § 10's down managers (ADR 0042), for escalation (create-escalation.ts). A live `chain` manager
// whose process exits during a wake turn, nobody causing it (delivery tells: not a close, which
// archive, restart, stop and self-update all are, nor an operator interrupt), is marked `down`
// (the `sessions.down` column), so no wake respawns it (send-gate.ts) and § 5 skips it. Its open
// entries move to the next live ancestor, with one `crashed` entry naming it (a digest note
// instead when the router already left that ancestor one for the crashed turn); with none, it is
// a top-level manager, which pages (ADR 0063 § 8): its entries leave for the phone as
// `parent_down`, but for a `context-high` entry, which is dropped, and one push says it is down
// and how many wait, so it pages once however many entries it had. Every session that stops being
// routed with it is re-armed (§ 20's drop rule). The mark clears when a turn started by an
// operator's or its parent's send ends without an error.

export interface DownOptions {
  db: DatabaseSync;
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
}

export interface DownEdges {
  emit: (event: FluxEvent) => void;
  // The tree rows' chips may have moved.
  changed?: () => void;
  // Delivery looks at the manager's inbox again.
  poke?: (manager: string) => void;
}

// A top-level manager's way to the phone (escalation-sides.ts): `alone` takes one entry out of
// its inbox, pushing nothing, true when the phone may be told of it; `page` is the one push, with
// those entries' lines (`done from "Builder one": …`), so what they said still reaches the phone.
export interface Orphaned {
  alone: (e: InboxEntry, reason: string) => boolean;
  page: (manager: string, waiting: readonly string[]) => void;
}

export interface ManagerDown {
  // The manager's wake turn crashed.
  mark: (manager: string, edges: DownEdges, phone: Orphaned) => void;
  // Every logged event: a turn that clears the mark.
  observe: (event: KnownEvent, edges: DownEdges) => void;
}

const open = ['queued', 'in_flight'] as const;

const guarded = (what: string, run: () => void): void => {
  try {
    run();
  } catch (error) {
    console.error(`flux daemon: session ${what}: down manager: ${String(error)}`);
  }
};

// An entry with its `routed` row on the child's log, as the router writes one.
const add = (o: DownOptions, edges: DownEdges, entry: Omit<NewEntry, 'id'>): void => {
  let routed: FluxEvent | null = null;
  const id = randomBytes(4).toString('hex');
  o.inbox.add({ ...entry, id }, (s) => {
    const payload = { target: s.manager, entryId: id, kind: s.kind, waking: s.waking };
    routed = o.log.append(s.child, { type: 'routed', payload });
  });
  if (routed !== null) edges.emit(routed);
};

const handOver = (o: DownOptions, edges: DownEdges, manager: string, heir: string): void => {
  const moved = o.inbox.move(manager, heir).length;
  const told = o.inbox.about(manager).some((e) => e.manager === heir && e.kind === 'crashed');
  const what = moved === 0 ? '' : `; its ${String(moved)} undelivered entries move to you`;
  // Fixed words, well under the entry cap, so nothing to clip.
  const text = `down: its wake turn crashed, and no wake goes to it until a send to it completes a turn${what}`;
  const kind = told ? 'note' : 'crashed';
  add(o, edges, { manager: heir, child: manager, kind, waking: !told, text });
  edges.poke?.(heir);
};

const recordOf = (o: DownOptions, session: string) => {
  try {
    return o.sessions.get(session);
  } catch {
    return null;
  }
};

// An entry's line in the page: its kind, its child's title, its text.
const lineOf = (o: DownOptions, e: InboxEntry): string => {
  const title = recordOf(o, e.child)?.title ?? e.child;
  return e.text === '' ? `${e.kind} from "${title}"` : `${e.kind} from "${title}": ${e.text}`;
};

// No live ancestor: each entry out to the phone (§ 15's `parentDown` does the same), its
// `context-high` dropped instead, then one page; and every session whose nearest live manager this
// was re-armed once, an entry or not: with no live ancestor above the manager, none of them is
// routed now.
const orphaned = (
  o: DownOptions,
  manager: string,
  tree: ReturnType<typeof treeIndex>,
  phone: Orphaned,
): void => {
  const rearm = new Set<string>();
  const waiting: string[] = [];
  for (const entry of o.inbox.entries(manager, open)) {
    if (entry.kind !== 'context-high') {
      if (phone.alone(entry, 'parent_down')) waiting.push(lineOf(o, entry));
    } else if (o.inbox.drop(manager, entry.id)) rearm.add(entry.child);
  }
  phone.page(manager, waiting);
  for (const s of o.sessions.list()) {
    if (s.chain !== true && routePlan.nearestLive(tree, s.session) === manager)
      rearm.add(s.session);
  }
  for (const session of rearm) unrouteContext.unrouted(o.sessions, session);
};

// Whether the turn's provenance names the operator or the manager's parent.
const clears = (provenance: readonly string[], parent: string | undefined): boolean =>
  provenance.includes('operator') ||
  (parent !== undefined && provenance.includes(`manager:${parent}`));

export const managerDown = (o: DownOptions): ManagerDown => {
  const set = o.db.prepare('UPDATE sessions SET down = ? WHERE session = ?');
  // Down managers in a turn that will clear the mark if it ends cleanly.
  const clearing = new Set<string>();
  return {
    mark: (manager, edges, phone) => {
      guarded(manager, () => {
        const before = treeIndex(o.sessions);
        const r = before.get(manager);
        if (r?.chain !== true || r.archived === true || r.down === true) return;
        const heir = routePlan.nearestLive(before, manager);
        if (heir === null) orphaned(o, manager, before, phone);
        else handOver(o, edges, manager, heir);
        // Last, so a step that throws leaves the manager live, its entries still reachable.
        set.run(1, manager);
        edges.changed?.();
      });
    },
    observe: (event, edges) => {
      const { session } = event;
      if (event.type === 'turn.started') {
        const r = recordOf(o, session);
        const by = event.payload.provenance ?? [];
        if (r?.down === true && clears(by, r.parent)) clearing.add(session);
        else clearing.delete(session);
      } else if (event.type === 'turn.ended' && clearing.delete(session)) {
        // pi reports an errored turn by its `stopReason` (wake-binding.ts reads it the same way).
        const { error, stopReason } = event.payload;
        if (error === true || stopReason === 'error') return;
        guarded(session, () => {
          set.run(null, session);
          edges.changed?.();
        });
      }
    },
  };
};

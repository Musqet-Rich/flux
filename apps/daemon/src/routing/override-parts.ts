import type { FluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { TreeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import type { RoutingMarks } from './create-routing-marks.ts';
import type { InboxEntry } from './inbox-entry.ts';
import type { Drafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';
import { unrouteContext } from './unroute-context.ts';

// What the operator's override (ADR 0042 § 15, override.ts) and `routing: off` (routing-off.ts)
// share: which sessions are routed, dropping the entries about one, and sending one to the phone.

export interface OverrideOptions {
  sessions: SessionStore;
  inbox: InboxStore;
  log: EventLog;
  // The router's marks: a session leaving the tree loses its relay mark (relay-marks.ts).
  marks: RoutingMarks;
  emit: (event: FluxEvent) => void;
  // Writes notes with their `routed` events (route-turn.ts); nothing while routing is off.
  write: (child: string, drafts: Drafts) => void;
  // Routing is on (routing-gate.ts): with it off nothing is routed, so nothing is unrouted either.
  live: () => boolean;
  // Pushes an entry to the phone, under the operator's notify toggles; true when it was sent.
  phone: (entry: InboxEntry) => boolean;
}

// Routed: not a `chain` manager, and with a live `chain` ancestor (§ 22).
const routed = (tree: TreeIndex, session: string): boolean =>
  tree.get(session)?.chain !== true && routePlan.nearestLive(tree, session) !== null;

// § 20's drop rule, while routing is on (`routing: off` already re-armed every routed session).
const unrouted = (o: OverrideOptions, session: string): void => {
  if (o.live()) unrouteContext.unrouted(o.sessions, session);
};

// Drops the open entries about `session` (only `kind` when given), and returns them.
const dropAbout = (o: OverrideOptions, session: string, kind?: string): InboxEntry[] => {
  const open = o.inbox.about(session).filter((e) => kind === undefined || e.kind === kind);
  for (const e of open) o.inbox.drop(e.manager, e.id);
  return open;
};

// § 15's "drops entries about it, and leaves a note": the note goes, digest, to the nearest live
// ancestor it had, and the session stops being routed (§ 20's drop rule). With no live ancestor
// (a `down` manager's captain) the entries still go, with no note. Returns the entries dropped.
const leaving = (o: OverrideOptions, tree: TreeIndex, session: string, words: string) => {
  const dropped = dropAbout(o, session);
  const manager = routePlan.nearestLive(tree, session);
  if (manager === null || tree.get(session)?.chain === true) return dropped;
  const what =
    dropped.length === 0 ? '' : `; ${String(dropped.length)} undelivered entries about it dropped`;
  const note = { manager, kind: 'note', waking: false, text: `${words}${what}` };
  o.write(session, { copies: [], notes: [note] });
  unrouted(o, session);
  return dropped;
};

// § 10's escalation of one open entry: `escalated` on the child's log, and a push unless the phone
// already has it (`operatorPushed`) or a nudge sequence's idle push will carry it (`stuckExempt`).
// True when a push was sent.
const escalate = (
  o: Pick<OverrideOptions, 'inbox' | 'log' | 'emit' | 'phone'>,
  entry: InboxEntry,
  reason: string,
): boolean => {
  // Gone stale in flight (§ 22: the child has new work), a late `idle`, or an entry only the idle
  // flag made waking, is digest now: dropped, never pushed.
  if (entry.stale && (entry.kind === 'idle' || entry.idleWoke)) {
    o.inbox.drop(entry.manager, entry.id);
    return false;
  }
  if (!o.inbox.escalate(entry.manager, entry.id)) return false;
  const payload = { reason, entryId: entry.id, target: entry.manager };
  o.emit(o.log.append(entry.child, { type: 'escalated', payload }));
  return !entry.operatorPushed && !entry.stuckExempt && o.phone(entry);
};

export const overrideParts: {
  routed: typeof routed;
  unrouted: typeof unrouted;
  dropAbout: typeof dropAbout;
  leaving: typeof leaving;
  escalate: typeof escalate;
} = { routed, unrouted, dropAbout, leaving, escalate };

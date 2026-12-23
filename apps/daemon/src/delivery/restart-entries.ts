import { randomBytes } from 'node:crypto';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { StoppedSession } from '../self-update-marker.ts';
import type { NewEntry } from '../routing/inbox-entry.ts';
import { routePlan } from '../routing/route-plan.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { Stop } from './restart-stops.ts';
import { restartStops } from './restart-stops.ts';
import type { TurnOwner } from './turn-owner.ts';
import { turnOwner } from './turn-owner.ts';

// Who a start tells of what the restart stopped (ADR 0042 § 12, settle-restart.ts). A session
// caught mid-turn had routed work when it was a `chain` manager with entries in flight, or when its
// turn's `turn.started` provenance is not only `operator`, `self` and `update` (a manager's send, a
// wake, or no sender at all, which routes to its ancestor). A turn with no `turn.started` counts
// too, and so does one a manager, a wake or an unnamed sender wrote to after its last
// `turn.started`: folded into the turn, or sent as the daemon stopped, before the turn it starts. A
// row of the operator's or the box's own is not such a send (turn-owner.ts). Its nearest live
// manager is named, and with `write` gets a `restarted` entry, waking after a self-update, or, for
// a `chain` manager, which resumes its own Builders from its own entries, a digest note, so no two
// levels resume one Builder. The interrupted managers are named too.
//
// A clean stop also leaves a record of what it stopped (restart-stops.ts), so two more are told
// of. A session whose turn was the operator's or the box's own leaves its manager a digest note. An
// idle one with background tasks open leaves a note naming them, waking after a self-update, though
// it resumes itself (ADR 0048): its manager was counting on them. Neither is a `restarted` entry,
// which a newer one replaces: "nothing to send" must never replace "send it again". So neither is
// told to leave its work to its manager.
//
// After a self-update a child that resumes itself (one of those two, or a `chain` manager) reports
// how that ends, as any turn of its manager's does (`resuming`, ADR 0048 § 6), except one whose
// cut-off turn was the operator's, or the box's own after one of theirs (turn-owner.ts): what it
// resumes is still the operator's.

export interface EntriesOptions {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
  // The entries' ids; random unless a test gives them.
  newId?: () => string;
}

export interface Interrupted {
  sessions: readonly string[];
  // What a clean stop recorded.
  stopped: readonly StoppedSession[];
  // The `chain` managers that had entries in flight, read before they went back to `queued`.
  inFlight: ReadonlySet<string>;
}

const noteText = 'restarted; resuming its own Builders';

const add = (o: EntriesOptions, entry: NewEntry): void => {
  o.inbox.add(entry, (s) => {
    const payload = { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking };
    o.log.append(s.child, { type: 'routed', payload });
  });
};

type Draft = Pick<NewEntry, 'kind' | 'waking' | 'text' | 'digest'>;

const draftOf = (s: Stop, own: boolean, owner: TurnOwner, selfUpdate: boolean): Draft => {
  const driven = owner === 'manager';
  const text = restartStops.words(s, owner, selfUpdate);
  if (own && driven) {
    return { kind: 'note', waking: false, text: `${noteText}${text === '' ? '' : `; ${text}`}` };
  }
  if (driven) return { kind: 'restarted', waking: selfUpdate, text };
  if (selfUpdate && !own && !s.turn) return { kind: 'note', waking: true, text };
  return { kind: 'note', waking: false, text, digest: 'progress' };
};

// The children whose managers were told of the restart, for the message each is sent after a
// self-update (update/tell-updated.ts).
export interface Told {
  // Given a `restarted` entry, for a turn their manager drives: they leave the work to it.
  restarted: string[];
  // They resume by themselves, and the manager hears how that ends.
  resuming: string[];
}

// The managers to name; with `write`, their entries too, and who was told of.
const tell = (
  o: EntriesOptions,
  i: Interrupted,
  write: boolean,
  selfUpdate: boolean,
): Told & { named: string[] } => {
  const tree = treeIndex(o.sessions);
  const named = new Set<string>();
  const told: Told = { restarted: [], resuming: [] };
  const folds = (session: string): boolean => tree.get(session)?.harness !== 'opencode';
  for (const stop of restartStops.of(o.log, folds, i.sessions, i.stopped)) {
    const child = stop.session;
    const self = tree.get(child);
    const owner = stop.turn ? turnOwner(o.log, child, i.inFlight) : 'box';
    const driven = owner === 'manager';
    if (self === undefined || !(driven || stop.recorded)) continue;
    const own = self.chain === true;
    if (own && driven) named.add(child);
    const manager = routePlan.nearestLive(tree, child);
    if (self.parent === undefined || self.archived === true || manager === null) continue;
    if (driven || !stop.turn) named.add(manager);
    if (!write) continue;
    const id = o.newId?.() ?? randomBytes(4).toString('hex');
    add(o, { ...draftOf(stop, own, owner, selfUpdate), id, manager, child });
    if (driven && !own) told.restarted.push(child);
    else if (owner !== 'operator') told.resuming.push(child);
  }
  return { named: [...named], ...told };
};

export const restartEntries: { tell: typeof tell } = { tell };

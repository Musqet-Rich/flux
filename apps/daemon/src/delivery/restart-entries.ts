import { randomBytes } from 'node:crypto';

import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import { updateTexts } from '../update/update-texts.ts';
import type { NewEntry } from '../routing/inbox-entry.ts';
import { routePlan } from '../routing/route-plan.ts';
import { adoptedNote } from '../tree/adopted-note.ts';
import { treeIndex } from '../tree/tree-index.ts';

// Who a start tells of routed work it interrupted (ADR 0042 § 12, settle-restart.ts). A session
// caught mid-turn had routed work when it was a `chain` manager with entries in flight, or when
// its turn's `turn.started` provenance is not only `operator` and `self` (a manager's send, a
// wake, or no sender at all, which routes to its ancestor). A turn with no `turn.started` counts
// too, and so does one whose last `msg.user` came after its last `turn.started`: the daemon
// stopped between a send and the turn it started, and the row doesn't say who sent it. The box's
// own rows (an update's, ADR 0048, or an adoption note, #226, folded into the running turn) are
// not such a send: they are `self`, and known by their text. Its nearest live manager is named,
// and with `write` gets a `restarted` entry, waking after
// a self-update, or, for a `chain` manager, which resumes its own captains from its own entries,
// a digest note, so no two levels resume one captain. The interrupted managers are named too.

export interface EntriesOptions {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
  // The entries' ids; random unless a test gives them.
  newId?: () => string;
}

export interface Interrupted {
  sessions: readonly string[];
  // The `chain` managers that had entries in flight, read before they went back to `queued`.
  inFlight: ReadonlySet<string>;
}

const noteText = 'restarted; resuming its own captains';

const unrouted = new Set(['operator', 'self']);

// A row the box wrote (`self`): an update's (ADR 0048) or an adoption note (#226).
const box = (text: string): boolean => updateTexts.isOwn(text) || adoptedNote.isOwn(text);

const routedTurn = (o: EntriesOptions, session: string, inFlight: ReadonlySet<string>) => {
  if (inFlight.has(session)) return true;
  const start = o.log.lastOfType(session, 'turn.started');
  if (start === null || !fluxEvent.isKnown(start) || start.type !== 'turn.started') return true;
  const sent = o.log.typedSince(session, start.seq, ['msg.user']);
  const own = (e: (typeof sent)[number]): boolean =>
    fluxEvent.isKnown(e) && e.type === 'msg.user' && box(e.payload.text);
  if (sent.some((e) => !own(e))) return true;
  const p = start.payload.provenance ?? [];
  return p.length === 0 || p.some((source) => !unrouted.has(source));
};

const add = (o: EntriesOptions, entry: NewEntry): void => {
  o.inbox.add(entry, (s) => {
    const payload = { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking };
    o.log.append(s.child, { type: 'routed', payload });
  });
};

// The managers to name; with `write`, their entries too (`waking` after a self-update), and the
// sessions given a `restarted` entry (`restarted`).
const tell = (
  o: EntriesOptions,
  i: Interrupted,
  write: boolean,
  waking: boolean,
): { named: string[]; restarted: string[] } => {
  const tree = treeIndex(o.sessions);
  const named = new Set<string>();
  const restarted: string[] = [];
  for (const child of i.sessions) {
    const self = tree.get(child);
    const manager = routePlan.nearestLive(tree, child);
    if (!routedTurn(o, child, i.inFlight)) continue;
    if (self?.chain === true) named.add(child);
    if (self?.parent === undefined || manager === null) continue;
    named.add(manager);
    if (!write) continue;
    const own = self.chain === true;
    const draft = own
      ? { kind: 'note', waking: false, text: noteText }
      : { kind: 'restarted', waking, text: '' };
    const id = o.newId?.() ?? randomBytes(4).toString('hex');
    add(o, { ...draft, id, manager, child });
    if (!own) restarted.push(child);
  }
  return { named: [...named], restarted };
};

export const restartEntries: { tell: typeof tell } = { tell };

import type { HoldPass } from '../delivery/delivery-pace.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { Core } from './hold-core.ts';
import { holdCore } from './hold-core.ts';

// What an operator hold lets delivery send a manager (ADR 0042 §§ 5, 7, 13; delivery-pace.ts
// `pick`): with no hold every queued entry; under a hold its send started only the § 13 relays
// (G28: "such entries"), the rest staying queued; under an interrupt's nothing. Relays skip the
// 2-minute spacing either way. A relay is an entry from a session, or from below one, that the
// manager's operator turn sent to (`relayed_by`, relay-marks.ts).

const relaysOf = (c: Core, manager: string, queued: readonly InboxEntry[]): InboxEntry[] => {
  if (!holdCore.live(c)) return [];
  const tree = treeIndex(c.sessions);
  const relayed = (e: InboxEntry): boolean =>
    [e.child, ...tree.ancestors(e.child)].some((id) => c.marks.relayOf(id) === manager);
  return queued.filter((e) => relayed(e));
};

export const holdGate =
  (c: Core) =>
  (manager: string, queued: readonly InboxEntry[]): HoldPass => {
    const hold = holdCore.current(c, manager);
    if (hold?.kind === 'interrupt') return { held: true, all: [], relays: [] };
    const relays = relaysOf(c, manager, queued);
    return hold === null
      ? { held: false, all: queued, relays }
      : { held: true, all: relays, relays };
  };

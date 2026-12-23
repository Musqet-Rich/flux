import { randomBytes } from 'node:crypto';

import type { FluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import { entryText } from '../routing/entry-text.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { routePlan } from '../routing/route-plan.ts';
import { treeIndex } from '../tree/tree-index.ts';

// § 10's way up the chain (ADR 0063 § 8, for escalation-sides.ts): only a top-level manager
// pages, so a managed manager's stuck entry goes to its nearest live `chain` ancestor (`heirOf`)
// as one waking `stuck` entry about the manager, with its `routed` row on the manager's log; the
// entry itself is dropped. Delivery then looks at the ancestor's inbox.

interface Stores {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
}

interface Edges {
  emit: (event: FluxEvent) => void;
  poke?: (manager: string) => void;
}

const titleOf = (sessions: SessionStore, session: string): string => {
  try {
    return sessions.get(session).title;
  } catch {
    return session;
  }
};

// The manager's nearest live `chain` ancestor; null for a top-level manager.
const heirOf = (sessions: SessionStore, manager: string): string | null =>
  routePlan.nearestLive(treeIndex(sessions), manager);

// An entry in `manager`'s inbox about `child`, with its `routed` row on the child's log.
const add = (
  o: Stores,
  emit: (event: FluxEvent) => void,
  draft: { manager: string; child: string; kind: string; waking: boolean; text: string },
): void => {
  let routed: FluxEvent | null = null;
  const id = randomBytes(4).toString('hex');
  o.inbox.add({ id, ...draft }, (stored) => {
    const payload = { target: stored.manager, entryId: id, kind: draft.kind, waking: draft.waking };
    routed = o.log.append(draft.child, { type: 'routed', payload });
  });
  if (routed !== null) emit(routed);
};

// False when the entry was no longer open.
const up = (o: Stores, edges: Edges, e: InboxEntry, heir: string): boolean => {
  if (!o.inbox.drop(e.manager, e.id)) return false;
  const words = `a wake it has not taken: ${e.kind} from "${titleOf(o.sessions, e.child)}"`;
  // The entry is gone from the inbox now, so its line goes up whole: every need it carries.
  const text = entryText.prefixed(words, e.text, ': ');
  add(o, edges.emit, { manager: heir, child: e.manager, kind: 'stuck', waking: true, text });
  edges.poke?.(heir);
  return true;
};

export const escalateUp: {
  titleOf: typeof titleOf;
  heirOf: typeof heirOf;
  add: typeof add;
  up: typeof up;
} = { titleOf, heirOf, add, up };

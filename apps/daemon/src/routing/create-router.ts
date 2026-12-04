import { randomBytes } from 'node:crypto';

import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { chainGate } from '../chain-gate.ts';
import type { ReportStore } from '../chain-floor/create-report-store.ts';
import type { EventLog } from '../create-event-log.ts';
import type { SessionStore } from '../create-session-store.ts';
import { chainScope } from '../manager/chain-scope.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { InboxStore } from './create-inbox-store.ts';
import { routeParts } from './route-parts.ts';

// The router (ADR 0042 § 5): reads every logged event and, when a routed session raises an ask or
// ends a turn, writes the outcome into its managers' inboxes with a `routed` event per entry.
// Delivery is S2-12's. With the chain gate closed it reads and writes nothing. The notifier is
// untouched: a routed session's own pushes stop with § 13's notifier rules (S2-20).

export interface Router {
  // The daemon's event sink and its chain-gate override; until then the router reads nothing.
  connect: (sinks: { emit: (event: FluxEvent) => void; chainGate?: boolean }) => void;
  observe: (event: FluxEvent) => void;
  // The operator interrupted the session's turn (§ 4): its end is theirs, not a crash.
  interrupted: (session: string) => void;
  // The `msg.user` at `seq` is the operator's (the send path knows; the row doesn't say), so a
  // nudge sequence's own rows never read as the operator's.
  operatorWrote: (session: string, seq: number) => void;
  // A nudge sequence's step limit is killing the session's running turn (§ 20): not a crash.
  limited: (session: string) => void;
  // The session's agent was closed (any close, an idle one's included): nothing it was sent will
  // be taken now, so its tally goes.
  closed: (session: string) => void;
}

export interface RouterOptions {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
  reports: ReportStore;
  newId?: () => string;
}

const audit = new Set(['routed', 'wake', 'escalated']);

export const createRouter = (options: RouterOptions): Router => {
  let sinks: Parameters<Router['connect']>[0] | null = null;
  const open = (): boolean => sinks !== null && chainGate.open(sinks);
  const parts = routeParts({
    ...options,
    newId: options.newId ?? ((): string => randomBytes(4).toString('hex')),
    emit: (event) => sinks?.emit(event),
    tree: () => treeIndex(options.sessions),
    covers: (manager, session) => chainScope.covers(options.sessions, manager, session),
  });
  return {
    connect: (given) => {
      sinks = given;
    },
    observe: (event) => {
      if (!open() || audit.has(event.type) || !fluxEvent.isKnown(event)) return;
      // Never thrown into the event path: a routing fault loses one outcome, not the session.
      try {
        parts.observe(event);
      } catch (error) {
        console.error(`flux daemon: session ${event.session}: routing failed: ${String(error)}`);
      }
    },
    interrupted: (session) => {
      if (open()) parts.interrupted(session);
    },
    closed: (session) => {
      parts.closed(session);
    },
    limited: (session) => {
      if (open()) parts.limited(session);
    },
    operatorWrote: (session, seq) => {
      if (open()) parts.operatorWrote(session, seq);
    },
  };
};

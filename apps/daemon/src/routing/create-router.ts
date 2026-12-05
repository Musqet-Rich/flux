import { randomBytes } from 'node:crypto';

import type { FluxEvent, FluxSettings } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { SessionStore } from '../create-session-store.ts';
import { chainScope } from '../manager/chain-scope.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { contextHigh } from './context-high.ts';
import type { Parts } from './route-parts.ts';
import { routeParts } from './route-parts.ts';
import type { RouterOverride, RouterSinks } from './router-override.ts';
import { routerOverride } from './router-override.ts';
import { routingGate } from './routing-gate.ts';
import type { PartsOptions } from './turn-sources.ts';

// The router (ADR 0042 § 5): reads every logged event and, when a routed session raises an ask or
// ends a turn, writes the outcome into its managers' inboxes with a `routed` event per entry.
// Delivery is S2-12's. With the chain gate closed it reads and writes nothing, and `judge` leaves
// the notifier flat; with routing on it is § 13's phone rule (phone-rule.ts).

export interface Router extends RouterOverride {
  // The daemon's event sink and its chain-gate override; until then the router reads nothing.
  // `push` sends an entry § 15 takes to the phone.
  connect: (sinks: RouterSinks) => void;
  observe: (event: FluxEvent) => void;
  // The operator interrupted the session's turn (§ 4): its end is theirs, not a crash.
  interrupted: (session: string) => void;
  // The `msg.user` at `seq` is the operator's (the send path knows; the row doesn't say), so a
  // nudge sequence's own rows never read as the operator's.
  operatorWrote: (session: string, seq: number) => void;
  // A nudge sequence's step limit, armed when the log stood at `since`, is killing the session's
  // running turn (§ 20): not a crash.
  limited: (session: string, since: number) => void;
  // The session's context rose to `level` from a reading (§ 20): a routed session's nearest live
  // ancestor gets a digest `context-high` entry, and true says so, so the tracker pushes nothing.
  contextHigh: (session: string, level: 'high' | 'red', tokens: number) => boolean;
  // The session's agent was closed (any close, an idle one's included): nothing it was sent will
  // be taken now, so its tally goes.
  closed: (session: string) => void;
  // The session was archived or unarchived: its § 19 and § 5 marks go (create-routing-marks.ts).
  forget: (session: string) => void;
  // Whether the event reaches the phone, for the notifier, before the router reads it (§ 13).
  judge: Parts['judge'];
}

export interface RouterOptions extends Pick<PartsOptions, 'log' | 'inbox' | 'reports' | 'marks'> {
  sessions: SessionStore;
  settings: { get: () => FluxSettings; getRouting: () => boolean };
  newId?: () => string;
}

const audit = new Set(['routed', 'wake', 'escalated']);

// The phone rule while routing is on, else flat. A fault in it leaves the event to today's rule,
// never thrown into the event path.
const phone =
  (judge: Parts['judge'], open: () => boolean): Parts['judge'] =>
  (event) => {
    try {
      return open() ? judge(event) : { kind: 'flat' };
    } catch (error) {
      console.error(`flux daemon: session ${event.session}: phone rule failed: ${String(error)}`);
      return { kind: 'flat' };
    }
  };

export const createRouter = (options: RouterOptions): Router => {
  let sinks: RouterSinks | null = null;
  const open = (): boolean => sinks !== null && routingGate.on(sinks, options.settings);
  const parts = routeParts({
    ...options,
    newId: options.newId ?? ((): string => randomBytes(4).toString('hex')),
    emit: (event) => sinks?.emit(event),
    tree: () => treeIndex(options.sessions),
    covers: (manager, session) => chainScope.covers(options.sessions, manager, session),
  });
  const high = contextHigh(options, parts.write);
  const overrides = routerOverride({ ...options, parts, live: open, sinks: () => sinks });
  return {
    ...overrides,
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
    forget: (session) => {
      options.marks.forget(session);
    },
    limited: (session, since) => {
      if (open()) parts.limited(session, since);
    },
    contextHigh: (session, level, tokens) => open() && high(session, level, tokens),
    judge: phone(parts.judge, open),
    operatorWrote: (session, seq) => {
      if (open()) parts.operatorWrote(session, seq);
    },
  };
};

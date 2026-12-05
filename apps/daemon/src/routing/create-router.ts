import { randomBytes } from 'node:crypto';

import type { FluxEvent, FluxSettings } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import type { SessionStore } from '../create-session-store.ts';
import { chainScope } from '../manager/chain-scope.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { FailedPush } from './context-high.ts';
import { contextHigh } from './context-high.ts';
import type { Parts, PartsInput } from './route-parts.ts';
import { routeParts } from './route-parts.ts';
import type { RouterOverride, RouterOverrideOptions, RouterSinks } from './router-override.ts';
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
  // With `failed`, a nudge sequence's failure or still-red push: the entry is waking.
  contextHigh: (
    session: string,
    level: 'high' | 'red',
    tokens: number,
    failed?: FailedPush,
  ) => boolean;
  // The idle push a failure push was folded into went (`pushed`) or was dropped: the session's
  // held `context-high` entries are released (§ 20).
  contextReleased: (session: string, pushed: boolean) => void;
  // The session's agent was closed (any close, an idle one's included): nothing it was sent will
  // be taken now, so its tally goes.
  closed: (session: string) => void;
  // The session was archived or unarchived: its § 19 and § 5 marks go (create-routing-marks.ts),
  // and what the router held of it in memory, as on a close.
  forget: (session: string) => void;
  // The daemon started (§ 12): § 6's late completion judges the turns recorded before it, but
  // for managers above a session it caught mid-turn (`interrupted`).
  started: (interrupted: readonly string[]) => void;
  // The daemon is stopping: what the closes would drop is kept for the next start.
  stopping: () => void;
  // Writes notes about the session into their managers' inboxes (an operator hold's end, § 5).
  note: (child: string, notes: Parameters<Parts['write']>[1]['notes']) => void;
  // What kept the session active under § 4's quiet test has ended (an operator hold, § 5): a
  // routed captain now quiet raises its `idle` (§ 22).
  quietChanged: (session: string) => void;
  // The session's process exited, `caused` by an interrupt or a close, or not: only the current
  // process's tasks count (§ 4), and one that ends by itself raises a pending `idle` (§ 22).
  exited: (session: string, caused: boolean) => void;
  // A manager is about to close or `/clear` the session: that close makes no entry for it (§ 19).
  // Null when the close has finished.
  closing: (session: string, manager: string | null) => void;
  // Whether the event reaches the phone, for the notifier, before the router reads it (§ 13).
  judge: Parts['judge'];
}

export interface RouterOptions extends Pick<
  PartsOptions,
  'log' | 'inbox' | 'reports' | 'marks' | 'stormDue'
> {
  // ADR 0058 § 5's pending background PR waits (pr-wake-store.ts); none when absent.
  waiting?: PartsOptions['waiting'];
  sessions: SessionStore;
  settings: { get: () => FluxSettings; getRouting: () => boolean };
  newId?: () => string;
  // § 4's operator hold (hold/create-holds.ts); none when absent. The clock and timers § 22's late `idle` uses.
  held?: PartsInput['held'];
  now?: () => number;
  schedule?: PartsInput['schedule'];
  // § 10's push folding, shared with delivery (open-routing.ts).
  fold?: NonNullable<RouterOverrideOptions['fold']>;
}

const realSchedule: PartsInput['schedule'] = (run, ms) => {
  const handle = setTimeout(run, Math.max(0, ms));
  handle.unref();
  return {
    cancel: () => {
      clearTimeout(handle);
    },
  };
};

// Never thrown into the event path, a timer or the supervisor's exit: a routing fault loses one
// outcome, not the session or the daemon. `what` names it in the log.
const safely = (what: string, run: () => void): void => {
  try {
    run();
  } catch (error) {
    console.error(`flux daemon: ${what}: routing failed: ${String(error)}`);
  }
};

// § 4's hold and § 22's clock and timers; a timer that fires once the gate has closed, or
// routing is off, does nothing.
const quietOptions = (options: RouterOptions, open: () => boolean) => {
  const schedule = options.schedule ?? realSchedule;
  return {
    held: options.held ?? ((): boolean => false),
    now: options.now ?? Date.now,
    schedule: (run: () => void, ms: number) =>
      schedule(() => {
        if (open()) safely('an idle timer', run);
      }, ms),
  };
};

// § 4's, § 22's and a start's calls from outside the event path, each only with the gate open.
const quietCalls = (
  parts: Parts,
  open: () => boolean,
): Pick<Router, 'quietChanged' | 'exited' | 'closing' | 'started' | 'stopping'> => ({
  stopping: parts.stopping,
  started: (interrupted) => {
    if (open())
      safely('a start', () => {
        parts.started(interrupted);
      });
  },
  quietChanged: (session) => {
    if (open())
      safely(`session ${session}`, () => {
        parts.quietChanged(session);
      });
  },
  exited: (session, caused) => {
    if (open())
      safely(`session ${session}`, () => {
        parts.exited(session, caused);
      });
  },
  closing: (session, manager) => {
    if (open())
      safely(`session ${session}`, () => {
        parts.closing(session, manager);
      });
  },
});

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

// § 20's calls from the context tracker, each only with the gate open and routing on.
const contextCalls = (
  options: RouterOptions,
  parts: Parts,
  open: () => boolean,
): Pick<Router, 'contextHigh' | 'contextReleased'> => {
  const high = contextHigh(options, parts.write);
  return {
    contextHigh: (session, level, tokens, failed) => open() && high(session, level, tokens, failed),
    contextReleased: (session, pushed) => {
      if (open())
        safely(`session ${session}`, () => {
          options.inbox.release(session, pushed);
        });
    },
  };
};

export const createRouter = (options: RouterOptions): Router => {
  let sinks: RouterSinks | null = null;
  const open = (): boolean => sinks !== null && routingGate.on(sinks, options.settings);
  const parts = routeParts({
    ...options,
    ...quietOptions(options, open),
    newId: options.newId ?? ((): string => randomBytes(4).toString('hex')),
    emit: (event) => sinks?.emit(event),
    tree: () => treeIndex(options.sessions),
    covers: (manager, session) => chainScope.covers(options.sessions, manager, session),
    waiting: options.waiting ?? ((): boolean => false),
  });
  const overrides = routerOverride({ ...options, parts, live: open, sinks: () => sinks });
  return {
    ...overrides,
    ...quietCalls(parts, open),
    ...contextCalls(options, parts, open),
    connect: (given) => {
      sinks = given;
    },
    observe: (event) => {
      if (!open() || audit.has(event.type) || !fluxEvent.isKnown(event)) return;
      safely(`session ${event.session}`, () => {
        parts.observe(event);
      });
    },
    interrupted: (session) => {
      if (open()) parts.interrupted(session);
    },
    closed: parts.closed,
    forget: (session) => {
      options.marks.forget(session);
      parts.closed(session);
    },
    limited: (session, since) => {
      if (open()) parts.limited(session, since);
    },
    note: (child, notes) => {
      if (open())
        safely(`session ${child}`, () => {
          parts.write(child, { copies: [], notes });
        });
    },
    operatorWrote: (session, seq) => {
      if (open()) parts.operatorWrote(session, seq);
    },
    judge: phone(parts.judge, open),
  };
};

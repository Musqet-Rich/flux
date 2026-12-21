import type { FluxEvent, FluxSettings } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { UnchainPlan } from '../tree/unchain.ts';
import { override } from './override.ts';
import type { OverrideOptions } from './override-parts.ts';
import type { Parts } from './route-parts.ts';
import { phoneEntry } from './phone-entry.ts';
import type { PushFold } from './create-push-fold.ts';
import { routingGate } from './routing-gate.ts';
import { routingOff } from './routing-off.ts';

// The router's § 15 calls (ADR 0042, create-router.ts), each only with the chain gate open
// (`gated`): the session was just archived; the operator is about to detach it (`parent` null) or
// re-parent it; `routing` was just switched (off escalates and drops; either way the tallies go,
// so a turn half-seen is never routed); a tree call or an unarchive is about to unchain. `live` is
// routing on (routing-gate.ts). A fault is logged, never thrown: the archive or tree call it
// rides on has already been saved, and its caller still has steps to run.

export interface RouterSinks {
  emit: (event: FluxEvent) => void;
  // Sends an entry § 15 takes to the phone.
  push?: (message: PushMessage) => Promise<void>;
  chainGate?: boolean;
}

export interface RouterOverride {
  // `by`: the manager that closed it (`flux_update` with `archive`), absent for the operator's archive.
  archived: (session: string, by?: string) => void;
  detaching: (session: string, parent: string | null) => void;
  switched: (on: boolean) => void;
  // `note`: the operator turned `chain` off (`sessions.setChain`), so the manager's parent is told.
  unchaining: (change: UnchainPlan, note: boolean) => void;
}

export interface RouterOverrideOptions extends Pick<
  OverrideOptions,
  'sessions' | 'inbox' | 'log' | 'marks'
> {
  settings: { get: () => FluxSettings };
  parts: Pick<Parts, 'write' | 'closed' | 'unrecord'>;
  live: () => boolean;
  sinks: () => RouterSinks | null;
  // § 10's folding of the pushes it sends (create-push-fold.ts); each goes at once without one.
  fold?: PushFold;
}

const guarded = (what: string, run: () => void): void => {
  try {
    run();
  } catch (error) {
    console.error(`flux daemon: routing override (${what}) failed: ${String(error)}`);
  }
};

// A routing switch: a turn half-seen is never routed, and none judged before it is judged after.
const forgetAll = (o: RouterOverrideOptions): void => {
  for (const s of o.sessions.list()) {
    o.parts.closed(s.session);
    o.parts.unrecord(s.session);
  }
};

export const routerOverride = (o: RouterOverrideOptions): RouterOverride => {
  const gated = (): boolean => {
    const sinks = o.sinks();
    return sinks !== null && routingGate.open(sinks);
  };
  const sides: OverrideOptions = {
    ...o,
    emit: (event) => o.sinks()?.emit(event),
    write: (child, drafts) => {
      if (o.live()) o.parts.write(child, drafts);
    },
    phone: phoneEntry(o.settings, (message) => {
      const push = o.sinks()?.push;
      if (push === undefined) return false;
      if (o.fold === undefined) void push(message);
      else o.fold.send(push, message);
      return true;
    }),
  };
  const run = (what: string, step: () => void): void => {
    if (gated()) guarded(what, step);
  };
  return {
    archived: (session, by) => {
      run(`archive ${session}`, () => {
        o.parts.unrecord(session);
        override.archived(sides, session, by);
      });
    },
    detaching: (session, parent) => {
      run(`detach ${session}`, () => {
        override.detaching(sides, session, parent);
      });
    },
    unchaining: (change, note) => {
      run('unchain', () => {
        for (const s of change.unchained) o.parts.unrecord(s);
        override.unchaining(sides, change, note);
      });
    },
    switched: (on) => {
      run('routing switch', () => {
        if (!on) routingOff(sides);
      });
      if (gated()) forgetAll(o);
    },
  };
};

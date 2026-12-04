import type { FluxEvent, FluxSettings } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { InboxEntry } from './inbox-entry.ts';
import { override } from './override.ts';
import type { OverrideOptions } from './override-parts.ts';
import type { Parts } from './route-parts.ts';
import { routingGate } from './routing-gate.ts';
import { routingOff } from './routing-off.ts';

// The router's § 15 calls (ADR 0042, create-router.ts), each only with the chain gate open
// (`gated`): the session was just archived; the operator is about to detach it (`parent` null) or
// re-parent it; `routing` was just switched (off escalates and drops; either way the tallies go,
// so a turn half-seen is never routed). `live` is routing on (routing-gate.ts).

export interface RouterSinks {
  emit: (event: FluxEvent) => void;
  // Sends an entry § 15 takes to the phone.
  push?: (message: PushMessage) => Promise<void>;
  chainGate?: boolean;
}

export interface RouterOverride {
  archived: (session: string) => void;
  detaching: (session: string, parent: string | null) => void;
  switched: (on: boolean) => void;
}

export interface RouterOverrideOptions extends Pick<OverrideOptions, 'sessions' | 'inbox' | 'log'> {
  settings: { get: () => FluxSettings };
  parts: Pick<Parts, 'write' | 'closed'>;
  live: () => boolean;
  sinks: () => RouterSinks | null;
}

export const routerOverride = (o: RouterOverrideOptions): RouterOverride => {
  const gated = (): boolean => {
    const sinks = o.sinks();
    return sinks !== null && routingGate.open(sinks);
  };
  // An entry the phone gets instead of a manager: an ask under `notifyOnAsk`, else `notifyOnDone`.
  const phone = (entry: InboxEntry): void => {
    const ask = entry.kind === 'ask';
    const flux = o.settings.get();
    if (ask ? flux.notifyOnAsk : flux.notifyOnDone) {
      const message = { session: entry.child, type: ask ? 'ask' : 'notify', summary: entry.text };
      void o.sinks()?.push?.(message);
    }
  };
  const sides: OverrideOptions = {
    ...o,
    emit: (event) => o.sinks()?.emit(event),
    write: (child, drafts) => {
      if (o.live()) o.parts.write(child, drafts);
    },
    phone,
  };
  return {
    archived: (session) => {
      if (gated()) override.archived(sides, session);
    },
    detaching: (session, parent) => {
      if (gated()) override.detaching(sides, session, parent);
    },
    switched: (on) => {
      if (!gated()) return;
      if (!on) routingOff(sides);
      for (const s of o.sessions.list()) o.parts.closed(s.session);
    },
  };
};

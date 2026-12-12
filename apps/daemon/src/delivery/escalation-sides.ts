import { randomBytes } from 'node:crypto';

import type { FluxEvent } from '@flux/protocol';

import { entryText } from '../routing/entry-text.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { overrideParts } from '../routing/override-parts.ts';
import { phoneEntry } from '../routing/phone-entry.ts';
import { unrouteContext } from '../routing/unroute-context.ts';
import type { PushFold } from '../routing/create-push-fold.ts';
import type { EscalationEdges, EscalationOptions } from './create-escalation.ts';

// What § 10's escalation (create-escalation.ts) does to the outside: an entry leaves for the
// phone (override-parts.ts `escalate`: the `escalated` row, then a push unless the phone already
// has it) with every open copy of its ask (but a riding one when stuck), an ask pushed once
// whenever its copies leave; the manager whose inbox it left gets a digest note ("escalated to
// operator at 10:12"), so it and the operator never both act on it unknowingly; and the
// `rate_limited` push. Every push goes through § 10's fold.

export interface EscalationSides {
  escalate: (entry: InboxEntry, reason: string) => void;
  // One entry alone to the phone, with no copies and no note (§ 10's `parent_down` for a down
  // manager, as § 15's does): `escalated` on the child's log, pushed unless the phone has it.
  alone: (entry: InboxEntry, reason: string) => void;
  // A `context-high` entry whose wakes keep failing (stuck-clock.ts `spent`): dropped, with its
  // child re-armed so a later reading routes again, as for a down manager's (manager-down.ts).
  spent: (entry: InboxEntry) => void;
  // A harness held by a rate limit for over 10 minutes: its managers with waking entries queued.
  rateLimited: (held: readonly { session: string; waiting: number }[]) => void;
}

export interface SidesState {
  // The entry is in flight riding along with the operator's message (§ 7).
  riding: (e: InboxEntry) => boolean;
  // The asks already pushed, by id.
  asks: { has: (askId: string) => boolean; add: (askId: string) => void };
}

type Options = Pick<EscalationOptions, 'log' | 'sessions' | 'inbox' | 'settings' | 'now'> & {
  fold: PushFold;
};

const titleOf = (o: Options, session: string): string => {
  try {
    return o.sessions.get(session).title;
  } catch {
    return session;
  }
};

// A digest note in the manager's inbox, with its `routed` row on the child's log.
const note = (o: Options, emit: (event: FluxEvent) => void, e: InboxEntry, text: string) => {
  let routed: FluxEvent | null = null;
  const id = randomBytes(4).toString('hex');
  const draft = { id, manager: e.manager, child: e.child, kind: 'note', waking: false, text };
  o.inbox.add(draft, (stored) => {
    const payload = { target: stored.manager, entryId: id, kind: 'note', waking: false };
    routed = o.log.append(e.child, { type: 'routed', payload });
  });
  if (routed !== null) emit(routed);
};

// Every open copy of the entry's ask (§ 5 copies one to several managers) but those `skip` names,
// or the entry alone. A stuck one leaves a riding copy where it is (the operator is present
// there; a stuck entry itself never rides); its last call takes every copy, since the operator
// never sees a child's ask in a ride.
const copiesOf = (o: Options, e: InboxEntry, skip: (c: InboxEntry) => boolean): InboxEntry[] =>
  e.askId === null ? [e] : o.inbox.about(e.child).filter((c) => c.askId === e.askId && !skip(c));

const none = (): boolean => false;

type Send = (message: { session: string; type: string; summary: string }) => boolean;

// An entry to the phone under its toggle; an ask already pushed counts as told, and is not pushed
// again.
const onceOf = (o: Options, state: SidesState, send: Send) => {
  const phone = phoneEntry(o.settings, send);
  return (e: InboxEntry): boolean => {
    if (e.askId !== null && state.asks.has(e.askId)) return true;
    const sent = phone(e);
    if (sent && e.askId !== null) state.asks.add(e.askId);
    return sent;
  };
};

const rateLimited = (
  o: Options,
  edges: EscalationEdges,
  send: Send,
  held: readonly { session: string; waiting: number }[],
): void => {
  for (const { session } of held) {
    const payload = { reason: 'rate_limited', target: session };
    edges.emit(o.log.append(session, { type: 'escalated', payload }));
  }
  const [first] = held;
  // "Needs you" (ADR 0060 § 1), so under its toggle.
  if (first === undefined || !o.settings.get().notifyOnAsk) return;
  const titles = held.map((h) => `"${titleOf(o, h.session)}"`).join(', ');
  const waiting = held.reduce((sum, h) => sum + h.waiting, 0);
  send({
    session: first.session,
    type: 'notify',
    summary: `${titles} held by a usage limit; ${String(waiting)} waiting`,
  });
};

export const escalationSides = (
  o: Options,
  edges: EscalationEdges,
  state: SidesState,
): EscalationSides => {
  const send: Send = (message) => {
    if (edges.push === null) return false;
    o.fold.send(edges.push, message);
    return true;
  };
  const once = onceOf(o, state, send);
  return {
    spent: (entry) => {
      if (!o.inbox.drop(entry.manager, entry.id)) return;
      unrouteContext.unrouted(o.sessions, entry.child);
      console.error(`flux daemon: context-high for ${entry.child} dropped: its wakes kept failing`);
    },
    escalate: (entry, reason) => {
      // On the box's UTC clock, as coalescing's history is.
      const at = new Date(o.now()).toISOString().slice(11, 16);
      for (const e of copiesOf(o, entry, reason === 'stuck' ? state.riding : none)) {
        overrideParts.escalate({ ...o, emit: edges.emit, phone: once }, e, reason);
        if (o.inbox.find(e.manager, e.id)?.state !== 'escalated') continue;
        const words = `${e.kind} entry ${e.id} escalated to operator at ${at} (${reason})`;
        note(o, edges.emit, e, entryText.clip(words));
      }
    },
    alone: (entry, reason) => {
      overrideParts.escalate({ ...o, emit: edges.emit, phone: once }, entry, reason);
    },
    rateLimited: (held) => {
      rateLimited(o, edges, send, held);
    },
  };
};

import type { FluxEvent } from '@flux/protocol';

import { entryText } from '../routing/entry-text.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { overrideParts } from '../routing/override-parts.ts';
import { phoneEntry } from '../routing/phone-entry.ts';
import { unrouteContext } from '../routing/unroute-context.ts';
import type { PushFold } from '../routing/create-push-fold.ts';
import type { EscalationEdges, EscalationOptions } from './create-escalation.ts';
import { escalateUp } from './escalate-up.ts';

// What § 10's escalation (create-escalation.ts) does to the outside. Only a top-level manager
// pages (ADR 0063 § 8): a stuck entry in a managed manager's inbox goes up, to its nearest live
// `chain` ancestor, as one waking `stuck` entry about the manager (its `routed` row on the
// manager's log), the entry itself dropped; a top-level manager's goes to the phone
// (override-parts.ts `escalate`: the `escalated` row, then a push unless the phone already has
// it). Either way the manager whose inbox it left gets a digest note ("escalated to operator at
// 10:12"), so it and whoever now has it never both act on it unknowingly. And the `rate_limited`
// push. Every push goes through § 10's fold.

export interface EscalationSides {
  // A stuck entry: up to the manager's manager, or to the phone from a top-level manager.
  escalate: (entry: InboxEntry, reason: string) => void;
  // A down top-level manager (manager-down.ts): one entry out to the phone, with no note and no
  // push of its own (`escalated` on the child's log), true when the phone may be told of it; and
  // the one push saying the manager is down.
  alone: (entry: InboxEntry, reason: string) => boolean;
  page: (manager: string, waiting: readonly string[]) => void;
  // A `context-high` entry whose wakes keep failing (stuck-clock.ts `spent`): dropped, with its
  // child re-armed so a later reading routes again, as for a down manager's (manager-down.ts).
  spent: (entry: InboxEntry) => void;
  // A harness held by a rate limit for over 10 minutes: its managers with waking entries queued.
  rateLimited: (held: readonly { session: string; waiting: number }[]) => void;
}

type Options = Pick<EscalationOptions, 'log' | 'sessions' | 'inbox' | 'settings' | 'now'> & {
  fold: PushFold;
};

const titleOf = (o: Options, session: string): string => escalateUp.titleOf(o.sessions, session);

// A digest note in the manager's inbox, about the entry's child.
const note = (o: Options, emit: (event: FluxEvent) => void, e: InboxEntry, text: string) => {
  escalateUp.add(o, emit, {
    manager: e.manager,
    child: e.child,
    kind: 'note',
    waking: false,
    text,
  });
};

type Send = (message: { session: string; type: string; summary: string }) => boolean;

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

export const escalationSides = (o: Options, edges: EscalationEdges): EscalationSides => {
  const send: Send = (message) => {
    if (edges.push === null) return false;
    o.fold.send(edges.push, message);
    return true;
  };
  // An entry to the phone under its toggle; whether that toggle lets it through, sending nothing.
  const phone = phoneEntry(o.settings, send);
  const allowed = phoneEntry(o.settings, () => true);
  return {
    spent: (entry) => {
      if (!o.inbox.drop(entry.manager, entry.id)) return;
      unrouteContext.unrouted(o.sessions, entry.child);
      console.error(`flux daemon: context-high for ${entry.child} dropped: its wakes kept failing`);
    },
    escalate: (entry, reason) => {
      // On the box's UTC clock, as coalescing's history is.
      const at = new Date(o.now()).toISOString().slice(11, 16);
      const heir = escalateUp.heirOf(o.sessions, entry.manager);
      if (heir === null) {
        overrideParts.escalate({ ...o, emit: edges.emit, phone }, entry, reason);
        if (o.inbox.find(entry.manager, entry.id)?.state !== 'escalated') return;
      } else if (!escalateUp.up(o, edges, entry, heir)) return;
      const to = heir === null ? 'operator' : `"${titleOf(o, heir)}"`;
      const words = `${entry.kind} entry ${entry.id} escalated to ${to} at ${at} (${reason})`;
      note(o, edges.emit, entry, entryText.clip(words));
    },
    alone: (entry, reason) =>
      overrideParts.escalate({ ...o, emit: edges.emit, phone: allowed }, entry, reason),
    page: (manager, waiting) => {
      // "Needs you" (ADR 0060 § 1), so under its toggle.
      if (!o.settings.get().notifyOnAsk) return;
      const head = `"${titleOf(o, manager)}" is down: its wake turn crashed. Send to it to bring it back.`;
      const lines = waiting.join('; ');
      const more = `${String(waiting.length)} waiting for you: ${lines}`;
      // The lines are entry text, escaped already, and only the operator reads a push: cut alone.
      const summary = waiting.length === 0 ? head : entryText.cut(`${head} ${more}`, entryText.cap);
      send({ session: manager, type: 'notify', summary });
    },
    rateLimited: (held) => {
      rateLimited(o, edges, send, held);
    },
  };
};

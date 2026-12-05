import { randomBytes } from 'node:crypto';

import type { FluxEvent } from '@flux/protocol';

import { entryText } from '../routing/entry-text.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { overrideParts } from '../routing/override-parts.ts';
import { phoneEntry } from '../routing/phone-entry.ts';
import type { PushFold } from '../routing/create-push-fold.ts';
import type { EscalationEdges, EscalationOptions } from './create-escalation.ts';

// What § 10's escalation (create-escalation.ts) does to the outside: an entry leaves for the
// phone (override-parts.ts `escalate`: the `escalated` row, then a push unless the phone already
// has it) with every open copy of its ask, pushed once; the manager whose inbox it left gets a
// digest note ("escalated to operator at 10:12"), so it and the operator never both act on it
// unknowingly; and the `rate_limited` push. Every push goes through § 10's fold.

export interface EscalationSides {
  escalate: (entry: InboxEntry, reason: string) => void;
  // `waiting` waking entries are queued for a manager held by a rate limit for over 10 minutes.
  rateLimited: (manager: string, waiting: number) => void;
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

// Every open copy of the entry's ask (§ 5 copies one to several managers) but one riding along
// with the operator's message (the caller's own entry never is), or the entry alone.
const copiesOf = (o: Options, e: InboxEntry, riding: (c: InboxEntry) => boolean): InboxEntry[] =>
  e.askId === null ? [e] : o.inbox.about(e.child).filter((c) => c.askId === e.askId && !riding(c));

// `riding`: the entry is in flight riding along with the operator's message (§ 7).
export const escalationSides = (
  o: Options,
  edges: EscalationEdges,
  riding: (e: InboxEntry) => boolean,
): EscalationSides => {
  const send = (message: { session: string; type: string; summary: string }): boolean => {
    if (edges.push === null) return false;
    o.fold.send(edges.push, message);
    return true;
  };
  const phone = phoneEntry(o.settings, send);
  return {
    escalate: (entry, reason) => {
      let pushed = false;
      const once = (e: InboxEntry): boolean => {
        pushed ||= phone(e);
        return pushed;
      };
      // On the box's UTC clock, as coalescing's history is.
      const at = new Date(o.now()).toISOString().slice(11, 16);
      for (const e of copiesOf(o, entry, riding)) {
        overrideParts.escalate({ ...o, emit: edges.emit, phone: once }, e, reason);
        if (o.inbox.find(e.manager, e.id)?.state !== 'escalated') continue;
        const words = `${e.kind} entry ${e.id} escalated to operator at ${at} (${reason})`;
        note(o, edges.emit, e, entryText.clip(words));
      }
    },
    rateLimited: (manager, waiting) => {
      const payload = { reason: 'rate_limited', target: manager };
      edges.emit(o.log.append(manager, { type: 'escalated', payload }));
      const flux = o.settings.get();
      if (!flux.notifyOnAsk && !flux.notifyOnIdle && !flux.notifyOnDone) return;
      const title = titleOf(o, manager);
      const summary = `"${title}" is held by a usage limit; ${String(waiting)} waiting for it`;
      send({ session: manager, type: 'notify', summary });
    },
  };
};

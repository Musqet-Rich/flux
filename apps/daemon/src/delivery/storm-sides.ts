import type { FluxEvent, FluxSettings } from '@flux/protocol';

import { clipLine } from '../clip-line.ts';
import type { EventLog } from '../create-event-log.ts';
import type { PushMessage } from '../create-notifier.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import { entryText } from '../routing/entry-text.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { phoneEntry } from '../routing/phone-entry.ts';
import { routePlan } from '../routing/route-plan.ts';

// What § 11's storms and breaker do to the outside (ADR 0042, create-storms.ts): an entry leaving
// the inbox for the phone (an `escalated` row with reason `storm` on the child's log, then a push
// under the operator's notify toggles unless the phone already has it, as § 10's escalation), the
// parent's note, and the `storm` pushes, sent unless all three notify toggles are off.

export interface SidesOptions {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
  settings: { get: () => FluxSettings };
  tree: () => Parameters<typeof routePlan.nearestLive>[0];
  emit: (event: FluxEvent) => void;
  // True when the message had somewhere to go.
  push: (message: PushMessage) => boolean;
  newId: () => string;
}

const titleOf = (sessions: SessionStore, session: string): string => {
  try {
    return sessions.get(session).title;
  } catch {
    return session;
  }
};

export interface StormSides {
  // Asks of a child in a storm go to the phone: every copy leaves its inbox, and an ask whose id is
  // not yet in `pushed` (the storm's own record) is pushed once and added to it.
  asks: (entries: readonly InboxEntry[], pushed: Set<string>) => void;
  // A child's storm began: its parent's note and the `storm` push.
  childTripped: (child: string, why: string) => void;
  // A manager's breaker tripped: the episode's `storm` push.
  managerTripped: (manager: string) => void;
  // A batch slot: every queued waking entry leaves for the phone, in one push.
  batch: (manager: string) => void;
}

const storm = (o: SidesOptions, session: string, summary: string): void => {
  const flux = o.settings.get();
  if (!flux.notifyOnAsk && !flux.notifyOnIdle && !flux.notifyOnDone) return;
  o.push({ session, type: 'storm', summary: clipLine(summary) });
};

// Out of the inbox; true when the phone may still be told (§ 20's flags say it has been).
const escalate = (o: SidesOptions, entry: InboxEntry): boolean => {
  if (!o.inbox.escalate(entry.manager, entry.id)) return false;
  const payload = { reason: 'storm', entryId: entry.id, target: entry.manager };
  o.emit(o.log.append(entry.child, { type: 'escalated', payload }));
  return !entry.operatorPushed && !entry.stuckExempt;
};

// A digest note in the manager's inbox, with its `routed` row on the child's log.
const note = (o: SidesOptions, manager: string, child: string, text: string): void => {
  let routed: FluxEvent | null = null;
  const draft = { id: o.newId(), manager, child, kind: 'note', waking: false, text };
  o.inbox.add(draft, (s) => {
    const payload = { target: s.manager, entryId: s.id, kind: s.kind, waking: s.waking };
    routed = o.log.append(child, { type: 'routed', payload });
  });
  if (routed !== null) o.emit(routed);
};

const childTripped = (o: SidesOptions, child: string, why: string): void => {
  const title = titleOf(o.sessions, child);
  const words = `storm: "${title}" looks stuck in a loop (${why}); for an hour its asks go to the operator and its other reports arrive as digest`;
  const manager = routePlan.nearestLive(o.tree(), child);
  if (manager !== null) note(o, manager, child, entryText.clip(words));
  storm(
    o,
    child,
    `"${title}" looks stuck in a loop (${why}); its questions come to you for an hour`,
  );
};

export const stormSides = (o: SidesOptions): StormSides => {
  const phone = phoneEntry(o.settings, o.push);
  // Whether the entry's own toggle (§ 10: the one its event would have used if flat) lets it
  // reach the phone, sending nothing.
  const allowed = phoneEntry(o.settings, () => true);
  return {
    asks: (entries, pushed) => {
      for (const e of entries) {
        if (!escalate(o, e) || pushed.has(e.id)) continue;
        pushed.add(e.id);
        phone(e);
      }
    },
    childTripped: (child, why) => {
      childTripped(o, child, why);
    },
    managerTripped: (manager) => {
      const title = titleOf(o.sessions, manager);
      storm(o, manager, `"${title}" is paused: over 24 wakes in an hour. Send to it to resume.`);
    },
    batch: (manager) => {
      // A `context-high` entry stays: it is never pushed (ADR 0060 § 1), so it waits for the
      // manager's next wake.
      const waking = o.inbox
        .entries(manager, ['queued'])
        .filter((e) => e.waking && e.kind !== 'context-high');
      const told = waking.filter((e) => escalate(o, e) && allowed(e));
      if (told.length === 0) return;
      const lines = told.map((e) => `${titleOf(o.sessions, e.child)} ${e.kind}`).join('; ');
      const title = titleOf(o.sessions, manager);
      storm(o, manager, `"${title}" is paused; ${String(told.length)} waiting for you: ${lines}`);
    },
  };
};

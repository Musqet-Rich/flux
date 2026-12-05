import type { FluxEvent, FluxSettings } from '@flux/protocol';

import { clipLine } from '../clip-line.ts';
import type { EventLog } from '../create-event-log.ts';
import type { PushMessage } from '../create-notifier.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { phoneEntry } from '../routing/phone-entry.ts';

// What § 11's breaker does to the outside (ADR 0042, create-storms.ts): an entry leaving the inbox
// for the phone (an `escalated` row with reason `storm` on the child's log, as § 10's escalation)
// and the `storm` pushes, sent unless all three notify toggles are off.

export interface SidesOptions {
  log: EventLog;
  sessions: SessionStore;
  inbox: InboxStore;
  settings: { get: () => FluxSettings };
  emit: (event: FluxEvent) => void;
  // True when the message had somewhere to go.
  push: (message: PushMessage) => boolean;
}

export interface StormSides {
  // A manager's breaker tripped: the episode's `storm` push.
  managerTripped: (manager: string) => void;
  // A batch slot: every queued waking entry leaves for the phone, in one push.
  batch: (manager: string) => void;
}

const titleOf = (sessions: SessionStore, session: string): string => {
  try {
    return sessions.get(session).title;
  } catch {
    return session;
  }
};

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

export const stormSides = (o: SidesOptions): StormSides => {
  // Whether the entry's own toggle (§ 10: the one its event would have used if flat) lets it
  // reach the phone, sending nothing.
  const allowed = phoneEntry(o.settings, () => true);
  return {
    managerTripped: (manager) => {
      const title = titleOf(o.sessions, manager);
      storm(o, manager, `"${title}" is paused: over 24 wakes in an hour. Send to it to resume.`);
    },
    batch: (manager) => {
      const waking = o.inbox.entries(manager, ['queued']).filter((e) => e.waking);
      const told = waking.filter((e) => escalate(o, e) && allowed(e));
      if (told.length === 0) return;
      const lines = told.map((e) => `${titleOf(o.sessions, e.child)} ${e.kind}`).join('; ');
      const title = titleOf(o.sessions, manager);
      storm(o, manager, `"${title}" is paused; ${String(told.length)} waiting for you: ${lines}`);
    },
  };
};

import type { FluxSettings } from '@flux/protocol';

import type { CommentStore } from './create-comment-store.ts';
import type { EventLog } from './create-event-log.ts';
import type { HeldStore, HeldWrite } from './create-held-store.ts';
import type { PushMessage } from './create-notifier.ts';
import type { SessionStore } from './create-session-store.ts';
import { dropHeldWrites } from './drop-held-writes.ts';
import { selfUpdateMarker } from './self-update-marker.ts';

// What a daemon start does with the writes a nudge sequence was holding when the last daemon
// stopped (ADR 0042 § 20, amending ADR 0017's restart). After a self-update the held writes are
// delivered once settling is done, so the sessions to resume are returned. After any other start
// (the operator stopping the daemon, a crash, a reboot) nothing is delivered, the operator's
// writes included, since a restarted box resumes only on a message sent after it: each is dropped
// with a `write.dropped`, and one `restarted` push names them, unless every notify toggle is off.

export interface SettleHeldOptions {
  log: EventLog;
  held: HeldStore;
  comments: Pick<CommentStore, 'unmark'>;
  sessions: Pick<SessionStore, 'get'>;
  settings: { get: () => FluxSettings };
  push: (message: PushMessage) => Promise<void>;
}

const titleOf = (sessions: SettleHeldOptions['sessions'], session: string): string => {
  try {
    return sessions.get(session).title;
  } catch {
    return session;
  }
};

const whose = (sessions: SettleHeldOptions['sessions'], write: HeldWrite): string => {
  if (write.sender.kind === 'operator') return 'your message';
  if (write.sender.kind !== 'manager') return 'a message';
  return `a message from ${titleOf(sessions, write.sender.manager)}`;
};

// The flat form of the `restarted` push (build step 1): each session and who it held writes from.
const summary = (lines: string[]): string =>
  `Flux restarted; these held messages were not delivered: ${lines.join('; ')}. Send again to continue.`;

const anyToggle = (flux: FluxSettings): boolean =>
  flux.notifyOnAsk || flux.notifyOnIdle || flux.notifyOnDone;

const settle = (options: SettleHeldOptions, selfUpdate: boolean): string[] => {
  const sessions = options.held.sessions();
  if (selfUpdate) return sessions;
  const lines: string[] = [];
  let first: string | null = null;
  for (const session of sessions) {
    const dropped = dropHeldWrites(options, session, 'daemon restarted');
    if (dropped.some((w) => w.sender.kind === 'operator')) options.held.setSkipNudge(session, true);
    if (dropped.length === 0) continue;
    first ??= session;
    const senders = [...new Set(dropped.map((w) => whose(options.sessions, w)))];
    lines.push(`${senders.join(' and ')} to ${titleOf(options.sessions, session)}`);
  }
  if (first !== null && anyToggle(options.settings.get())) {
    void options.push({ session: first, type: 'restarted', summary: summary(lines) });
  }
  return [];
};

export interface HeldAtStart extends SettleHeldOptions {
  dataDir: string;
  now: Date;
}

// At start, alongside settling: the marker decides. Returns the sessions a self-update left
// holding writes, for their supervisors to resume.
const atStart = (options: HeldAtStart): string[] =>
  settle(options, selfUpdateMarker.consume(options.dataDir, options.now));

export const settleHeldWrites: { settle: typeof settle; atStart: typeof atStart } = {
  settle,
  atStart,
};

import type { FluxSettings } from '@flux/protocol';

import type { CommentStore } from './create-comment-store.ts';
import type { EventLog } from './create-event-log.ts';
import type { HeldStore, HeldWrite } from './create-held-store.ts';
import type { PushMessage } from './create-notifier.ts';
import type { SessionStore } from './create-session-store.ts';
import { dropHeldWrites } from './drop-held-writes.ts';

// What a daemon start does with the writes a nudge sequence was holding when the last daemon
// stopped (ADR 0042 § 20, amending ADR 0017's restart). After a self-update the held writes are
// delivered once settling is done, so the sessions to resume are returned. After any other start
// (the operator stopping the daemon, a crash, a reboot) nothing is delivered, the operator's
// writes included, since a restarted box resumes only on a message sent after it: each is dropped
// with a `write.dropped`, and one `restarted` push names them, unless every notify toggle is off
// (a background PR wait's news and a local script's message are dropped too, but logged on the
// console, not pushed).

export interface SettleHeldOptions {
  log: EventLog;
  held: HeldStore;
  comments: Pick<CommentStore, 'unmark'>;
  sessions: Pick<SessionStore, 'get'>;
  settings: { get: () => FluxSettings };
  push: (message: PushMessage) => Promise<void>;
  // The chain gate is open, so the routing work of a start runs after this.
  routed?: boolean;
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

// A background PR wait's news (ADR 0058, the `pr` source) and a local script's message (ADR 0059,
// `script`) are no one's to send again, so the push leaves them out; the wait's pr_wake row is
// already gone, and the session's log still has the PR's `pr.changed` rows and the script's
// `msg.user`.
const unresendable: ReadonlySet<string> = new Set(['pr', 'script']);

const unsent = (session: string): void => {
  console.error(
    `flux daemon: session ${session}: a background PR wait's news or a local script's message ` +
      'dropped by the restart',
  );
};

const anyToggle = (flux: FluxSettings): boolean =>
  flux.notifyOnAsk || flux.notifyOnIdle || flux.notifyOnDone;

// After a self-update with the chain gate open (`routed`), a held `wake` (ADR 0042 § 7) is
// dropped, not delivered: the start sends its entries back to `queued` and wakes the manager
// afresh (delivery/settle-restart.ts), so its old text would carry them twice. With the gate
// closed nothing is dropped, as before.
const dropWakes = (options: SettleHeldOptions, sessions: readonly string[]): string[] => {
  for (const session of sessions) {
    const wakes = options.held.held(session).filter((w) => w.sender.kind === 'wake');
    const seqs = wakes.map((w) => w.seq);
    if (seqs.length > 0) dropHeldWrites(options, session, 'daemon restarted', seqs);
  }
  return options.held.sessions();
};

const settle = (options: SettleHeldOptions, selfUpdate: boolean): string[] => {
  const sessions = options.held.sessions();
  if (selfUpdate) return options.routed === true ? dropWakes(options, sessions) : sessions;
  const lines: string[] = [];
  let first: string | null = null;
  for (const session of sessions) {
    const dropped = dropHeldWrites(options, session, 'daemon restarted');
    if (dropped.some((w) => w.sender.kind === 'operator')) options.held.setSkipNudge(session, true);
    const resendable = dropped.filter((w) => !unresendable.has(w.sender.kind));
    if (resendable.length < dropped.length) unsent(session);
    if (resendable.length === 0) continue;
    first ??= session;
    const senders = [...new Set(resendable.map((w) => whose(options.sessions, w)))];
    lines.push(`${senders.join(' and ')} to ${titleOf(options.sessions, session)}`);
  }
  if (first !== null && anyToggle(options.settings.get())) {
    void options.push({ session: first, type: 'restarted', summary: summary(lines) });
  }
  return [];
};

// At start, alongside settling, the self-update marker (self-update-marker.ts) decides, read
// once by settle-orphans.ts, which hands the same answer to ADR 0042 § 12's restart.
export interface HeldAtStart extends SettleHeldOptions {
  dataDir: string;
  now: Date;
}

export const settleHeldWrites: { settle: typeof settle } = { settle };

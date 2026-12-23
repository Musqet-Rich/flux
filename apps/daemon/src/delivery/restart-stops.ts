import { fluxEvent } from '@flux/protocol';

import type { EventLog } from '../create-event-log.ts';
import { entryText } from '../routing/entry-text.ts';
import type { StoppedSession } from '../self-update-marker.ts';
import type { TurnOwner } from './turn-owner.ts';

// What a restart stopped of each session (ADR 0042 § 12, restart-entries.ts), and the words its
// manager is told it in. A crash leaves the sessions stored mid-turn (`interrupted`) and nothing
// about their tasks; a clean stop leaves a record of both (self-update-marker.ts).

export interface Stop {
  session: string;
  // Its turn was cut off.
  turn: boolean;
  // Its open tasks, as the agent described them.
  tasks: string[];
  // From a clean stop's record.
  recorded: boolean;
}

// The turn that was running at the stop ended by itself, without an error, while the agents wound
// down, and no write was left over: its outcome was routed, so nothing of it was cut off. A write
// sent after the turn's end is left over, and on opencode, which queues a write behind the running
// turn, so is one sent after its start.
const finished = (log: EventLog, session: string, folds: boolean): boolean => {
  const end = log.lastOfType(session, 'turn.ended');
  if (end === null || !fluxEvent.isKnown(end) || end.type !== 'turn.ended') return false;
  const { error, stopReason } = end.payload;
  if (error === true || stopReason === 'error') return false;
  const last = (type: string): number => log.lastOfType(session, type)?.seq ?? 0;
  const start = last('turn.started');
  return start < end.seq && last('msg.user') < (folds ? end.seq : start);
};

// The recorded tasks, less any that completed while the agents wound down: nothing of it was lost.
const cutOff = (log: EventLog, s: StoppedSession): string[] => {
  const completed = new Set<string>();
  for (const e of log.typedSince(s.session, 0, ['task.started', 'task.ended'])) {
    if (!fluxEvent.isKnown(e)) continue;
    if (e.type === 'task.started') completed.delete(e.payload.taskId);
    if (e.type === 'task.ended' && e.payload.status === 'completed') {
      completed.add(e.payload.taskId);
    }
  }
  return s.tasks.flatMap((t) => (t.id !== undefined && completed.has(t.id) ? [] : [t.description]));
};

// `folds`: whether the session's harness folds a write sent mid-turn into the turn.
const of = (
  log: EventLog,
  folds: (session: string) => boolean,
  interrupted: readonly string[],
  record: readonly StoppedSession[],
): Stop[] => {
  const recorded = record.map((s) => ({
    session: s.session,
    turn:
      interrupted.includes(s.session) || (s.running && !finished(log, s.session, folds(s.session))),
    tasks: s.tasks.length === 0 ? [] : cutOff(log, s),
    recorded: true,
  }));
  const known = new Set(recorded.map((s) => s.session));
  const crashed = interrupted
    .filter((session) => !known.has(session))
    .map((session) => ({ session, turn: true, tasks: [], recorded: false }));
  return [...crashed, ...recorded].filter((s) => s.turn || s.tasks.length > 0);
};

const list = (tasks: readonly string[]): string =>
  tasks.length === 0 ? '' : ` Stopped with it: ${tasks.join('; ')}`;

// After a self-update the child was told what stopped and carries on (ADR 0048); how that ends
// reaches its manager, unless what it carries on with is the operator's.
const resuming = 'it was told and is resuming by itself, so send nothing; that turn';
const outcome = {
  box: 'reports to you when it ends',
  operator: 'does not report to you, so read it for the outcome',
};

// A `manager`'s own turn: it sends again what it needs, and the child was told to wait for that.
// After any other start than a self-update's nobody told the child.
const words = (s: Stop, owner: TurnOwner, selfUpdate: boolean): string => {
  const driven = owner === 'manager';
  if (driven && s.tasks.length === 0) return '';
  const what = s.turn ? 'the daemon restarted during its turn' : 'the daemon restarted';
  if (driven) return entryText.clip(`${what}.${list(s.tasks)}`);
  const next = selfUpdate
    ? `${resuming} ${outcome[owner]}`
    : 'it has not been told, so send to it if it should carry on';
  return entryText.clip(`${what}; ${next}.${list(s.tasks)}`);
};

export const restartStops: { of: typeof of; words: typeof words } = { of, words };

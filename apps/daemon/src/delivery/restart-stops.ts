import type { EventLog } from '../create-event-log.ts';
import { entryText } from '../routing/entry-text.ts';
import type { StoppedSession } from '../self-update-marker.ts';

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

// The turn that was running at the stop reported and ended while the agents wound down: its
// outcome was routed, so nothing of it was cut off.
const finished = (log: EventLog, session: string): boolean => {
  const start = log.lastOfType(session, 'turn.started')?.seq ?? 0;
  const end = log.lastOfType(session, 'turn.ended')?.seq ?? 0;
  const report = log.lastOfType(session, 'report')?.seq ?? 0;
  const sent = log.lastOfType(session, 'msg.user')?.seq ?? 0;
  return end > start && report > start && sent < end;
};

const of = (
  log: EventLog,
  interrupted: readonly string[],
  record: readonly StoppedSession[],
): Stop[] => {
  const recorded = record.map((s) => ({
    session: s.session,
    turn: interrupted.includes(s.session) || (s.running && !finished(log, s.session)),
    tasks: s.tasks.map((t) => t.description),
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

// `driven`: the manager sends again what it needs, and the child was told to wait for that.
// Otherwise, after a self-update, the child was told what stopped and carries on (ADR 0048) in a
// turn that is the box's, which routes nothing (§ 4); after any other start nobody told it.
const words = (s: Stop, driven: boolean, selfUpdate: boolean): string => {
  if (driven && s.tasks.length === 0) return '';
  const what = s.turn ? 'the daemon restarted during its turn' : 'the daemon restarted';
  const resuming =
    'it was told and is resuming by itself, so send nothing; that turn does not report to you, so read it for the outcome';
  const next = selfUpdate ? resuming : 'it has not been told, so send to it if it should carry on';
  return entryText.clip(`${what}${driven ? '' : `; ${next}`}.${list(s.tasks)}`);
};

export const restartStops: { of: typeof of; words: typeof words; list: typeof list } = {
  of,
  words,
  list,
};

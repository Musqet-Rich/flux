import type { Command, Message } from '@flux/protocol';
import { commands, ids } from '@flux/protocol';

import { type SessionLog, sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { SessionRunner } from '../session/session-runner.ts';
import type { Step } from '../session/stop-task.ts';
import { turnEntries } from '../session/turn-entries.ts';
import type { CommandEntry } from './command-entry.ts';
import { messageEntries } from './message-entries.ts';
import { openSession } from './open-session.ts';
import type { Outcome } from './outcome.ts';

// Files that come with a message, and the rest of a long one, are not kept by any box yet. An
// agent must never be given only a part of what was said (1-log, 2.2).
const isWhole = ({ attachments, whole }: Message): boolean =>
  (attachments ?? []).length === 0 && typeof whole !== 'string';

// What runs a session, if it had anything to do since fluxd started.
export type RunnerOf = (session: string) => SessionRunner | undefined;

const cancel = (
  { log }: SessionParts,
  command: string,
  to: string,
  open: readonly CommandEntry[],
): Outcome => {
  const named = open.find(({ body }) => body.id === command);
  if (named !== undefined && named.body.to !== to) return { refused: 'not_possible' };
  const inTime = log.results(command).length === 0;
  // This result is what stops it, also if the command itself is still to come from another box.
  const refused = { id: command, state: 'refused', code: 'cancelled' };
  return { entries: inTime ? [{ kind: 'command.result', body: refused }] : [], answer: { inTime } };
};

const forSessions = new Set(['session.send', 'session.stop', 'session.continue', 'task.stop']);

const stepOf = (step: Step | undefined): Outcome => step ?? { refused: 'not_possible' };

// "Go on?", "Try again" and "Look again": what is held may go, and who pays is looked at anew.
// With nothing in the queue the agent is told to carry on.
const goOn = (log: SessionLog, newId: () => string): Outcome => {
  const { session } = log;
  if (log.queue().length > 0) return { entries: turnEntries.letGo(log), session };
  // It is at it already.
  if (log.state()?.doing !== 'none') return { refused: 'not_possible' };
  return {
    entries: [
      turnEntries.carryOn(log, newId(), { why: 'The person wants you to go on.', isGone: false }),
    ],
    session,
  };
};

// What a command to a running session comes to.
const toSession = (
  parts: SessionParts,
  { id, to, name, args }: Command,
  runner: RunnerOf,
): Outcome => {
  if (name === 'session.stop' && commands.understands(name, args)) {
    return stepOf(runner(to)?.stop(args.turn, id));
  }
  if (name === 'task.stop' && commands.understands(name, args)) {
    return stepOf(runner(to)?.stopTask(args.task, id));
  }
  if (name === 'session.continue') return goOn(sessionLog(parts, to), parts.newId);
  if (name === 'session.send' && commands.understands(name, args)) {
    if (!isWhole(args.message)) return { refused: 'unsupported' };
    return { entries: messageEntries(sessionLog(parts, to), id, args), session: to };
  }
  return { refused: 'unsupported' };
};

// What a command that may be done comes to. `open`: all commands without a result.
export const doCommand = (
  parts: SessionParts,
  command: Command,
  { open, runner }: { open: readonly CommandEntry[]; runner: RunnerOf },
): Outcome => {
  const { id, to, name, args } = command;
  if (name === 'cancel' && commands.understands(name, args)) {
    return cancel(parts, args.command, to, open);
  }
  if (name === 'session.open' && commands.understands(name, args)) {
    if (!ids.isMember(to)) return { refused: 'not_possible' };
    return isWhole(args.message) ? openSession(parts, id, args) : { refused: 'unsupported' };
  }
  if (ids.isSession(to)) return toSession(parts, command, runner);
  return { refused: forSessions.has(name) ? 'not_possible' : 'unsupported' };
};

import type { Command, CommandArgs } from '@flux/protocol';
import { commands } from '@flux/protocol';

import { type SessionLog, sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { Step } from '../session/stop-task.ts';
import { turnEntries } from '../session/turn-entries.ts';
import { messageEntries } from './message-entries.ts';
import type { Outcome } from './outcome.ts';
import { queueCommands } from './queue-commands.ts';
import type { SessionRunners } from './session-runners.ts';
import { whyNotTaken } from './why-not-taken.ts';

// What runs a session: `of` if it had anything to do since fluxd started, and `made` in any case.
export type Runners = Pick<SessionRunners, 'of' | 'made'>;

const names: ReadonlySet<string> = new Set([
  'session.send',
  'session.stop',
  'session.continue',
  'session.model',
  'task.stop',
  'worktree.remove',
  ...queueCommands.names,
]);

const stepOf = (step: Step | undefined): Outcome => step ?? { refused: 'not_possible' };

// "Go on?", "Try again" and "Look again": what is held may go, and who pays is looked at anew.
// With nothing in the queue that could go the agent is told to carry on, unless it has not begun: then
// there is nothing to carry on with, and its first message is all that it is to get.
const goOn = (log: SessionLog, { attachments, newId }: SessionParts): Outcome => {
  const { session } = log;
  const queue = log.queue();
  const freed = turnEntries.letGo(log);
  const { doing, turn = null } = log.state() ?? {};
  const isIdle = doing === 'none';
  if (
    queue.some(({ message }) => attachments.hasAll(message?.attachments)) ||
    (queue.length > 0 && !isIdle) ||
    (isIdle && turn === null)
  ) {
    return { entries: freed, session, isFreed: true };
  }
  // It is at it already.
  if (!isIdle) return { refused: 'not_possible' };
  return {
    entries: [
      ...freed,
      turnEntries.carryOn(log, newId(), { why: 'The person wants you to go on.', isGone: false }),
    ],
    session,
  };
};

// What a box does not have is kept all the same: it may have it later, and until then the session
// says what it runs on. The session hears of it as of every entry.
const choose = (log: SessionLog, { model, effort }: CommandArgs['session.model']): Outcome => ({
  entries: [
    log.change({ ...(model !== undefined && { model }), ...(effort !== undefined && { effort }) }),
  ],
});

// What a command to a running session comes to.
const toSession = (
  parts: SessionParts,
  { id, to, name, args }: Command,
  runners: Runners,
): Outcome => {
  if (name === 'session.stop' && commands.understands(name, args)) {
    return stepOf(runners.of(to)?.stop(args.turn, id));
  }
  if (name === 'task.stop' && commands.understands(name, args)) {
    return stepOf(runners.of(to)?.stopTask(args.task, id));
  }
  if (name === 'worktree.remove' && commands.understands(name, args)) {
    // With a folder it is for a box, about one that no session has.
    const { folder = null } = args;
    return folder === null
      ? stepOf(runners.made(to)?.removeWorktree({ command: id }))
      : { refused: 'unsupported' };
  }
  if (name === 'session.continue') return goOn(sessionLog(parts, to), parts);
  if (name === 'session.send' && commands.understands(name, args)) {
    const refused = whyNotTaken(args.message);
    if (refused !== undefined) return { refused };
    const hasFiles = parts.attachments.hasAll(args.message.attachments);
    const { newId } = parts;
    return {
      entries: messageEntries(sessionLog(parts, to), { id, newId, hasFiles }, args),
      session: to,
    };
  }
  if (name === 'session.model' && commands.understands(name, args)) {
    return choose(sessionLog(parts, to), args);
  }
  return queueCommands.toQueue(sessionLog(parts, to), name, args);
};

export const sessionCommands = { names, toSession };

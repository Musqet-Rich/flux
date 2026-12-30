import type { Command } from '@flux/protocol';
import { commands } from '@flux/protocol';

import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { contextCommands } from './context-commands.ts';
import { nextCommands } from './next-commands.ts';
import type { Outcome } from './outcome.ts';
import { queueCommands } from './queue-commands.ts';
import { sendCommand } from './send-command.ts';
import type { SessionRunners } from './session-runners.ts';
import { updateCommand } from './update-command.ts';

// What runs a session: `of` if it had anything to do since fluxd started, and `made` in any case.
export type Runners = Pick<SessionRunners, 'of' | 'made'>;

const names: ReadonlySet<string> = new Set([
  'session.send',
  'session.stop',
  'session.continue',
  'session.model',
  'session.update',
  'task.stop',
  'worktree.remove',
  ...contextCommands.names,
  ...queueCommands.names,
]);

const stepOf = (step: Outcome | undefined): Outcome => step ?? { refused: 'not_possible' };

// What a command to a running session comes to.
const toSession = (parts: SessionParts, command: Command, runners: Runners): Outcome => {
  const { id, to, name, args } = command;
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
  if (name === 'session.continue') return nextCommands.goOn(sessionLog(parts, to), parts);
  if (name === 'session.send' && commands.understands(name, args)) {
    return sendCommand(parts, sessionLog(parts, to), command, args);
  }
  if (name === 'session.model' && commands.understands(name, args)) {
    return nextCommands.choose(sessionLog(parts, to), args);
  }
  if (name === 'session.update' && commands.understands(name, args)) {
    return updateCommand(parts, command, args, () => runners.made(to));
  }
  return (
    contextCommands.toContext(parts, command, () => runners.made(to)) ??
    queueCommands.toQueue(sessionLog(parts, to), name, args)
  );
};

export const sessionCommands = { names, toSession };

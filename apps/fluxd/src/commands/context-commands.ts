import type { Command } from '@flux/protocol';
import { commands } from '@flux/protocol';

import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { SessionRunner } from '../session/session-runner.ts';
import { clearCommand } from './clear-command.ts';
import { compactCommand } from './compact-command.ts';
import type { Outcome } from './outcome.ts';

const names = ['session.compact', 'session.clear'] as const;

// What a command about all that the agent of a session has read comes to. Nothing if it is another one.
const toContext = (
  parts: SessionParts,
  { to, name, args }: Command,
  runner: () => Pick<SessionRunner, 'isResting'> | undefined,
): Outcome | undefined => {
  const log = sessionLog(parts, to);
  if (name === 'session.clear') return clearCommand(log, runner(), parts.newId);
  if (name !== 'session.compact' || !commands.understands(name, args)) return undefined;
  return compactCommand(log, args);
};

export const contextCommands = { names, toContext };

import { commands, ids } from '@flux/protocol';

import { boxUpdateCommand } from './box-update-command.ts';
import { cancelCommand } from './cancel-command.ts';
import type { CommandEntry } from './command-entry.ts';
import { openSession } from './open-session.ts';
import type { CommandParts } from './may-do.ts';
import type { Outcome } from './outcome.ts';
import { sessionCommands } from './session-commands.ts';
import type { SessionsHere } from './sessions-here.ts';
import { whyNotTaken } from './why-not-taken.ts';

// What a command that may be done comes to. `open`: all commands without a result.
export const doCommand = (
  parts: CommandParts,
  entry: CommandEntry,
  { open, ...its }: SessionsHere & { readonly open: readonly CommandEntry[] },
): Outcome => {
  const command = entry.body;
  const { to, name, args } = command;
  if (name === 'cancel' && commands.understands(name, args)) {
    return cancelCommand(parts, command, args.command, open);
  }
  if (name === 'session.open' && commands.understands(name, args)) {
    if (!ids.isMember(to)) return { refused: 'not_possible' };
    const refused = whyNotTaken(args.message);
    return refused === undefined ? openSession(parts, command, args) : { refused };
  }
  if (name === 'box.update' && commands.understands(name, args)) {
    if (!ids.isMember(to)) return { refused: 'not_possible' };
    const { updates } = parts;
    return updates ? boxUpdateCommand(parts, updates, entry, args) : { refused: 'unsupported' };
  }
  if (ids.isSession(to)) return sessionCommands.toSession(parts, command, its);
  return { refused: sessionCommands.names.has(name) ? 'not_possible' : 'unsupported' };
};

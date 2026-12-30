import type { Command } from '@flux/protocol';
import { commands, ids } from '@flux/protocol';

import type { SessionParts } from '../session/session-parts.ts';
import type { CommandEntry } from './command-entry.ts';
import { openSession } from './open-session.ts';
import type { Outcome } from './outcome.ts';
import { sessionCommands } from './session-commands.ts';
import type { SessionsHere } from './sessions-here.ts';
import { whyNotTaken } from './why-not-taken.ts';
import { withdraw } from './withdraw.ts';

const cancel = (
  parts: SessionParts,
  { to, by }: Command,
  command: string,
  open: readonly CommandEntry[],
): Outcome => {
  const { log } = parts;
  if (by.startsWith('session:')) return withdraw(parts, to, command);
  const named = open.find(({ body }) => body.id === command);
  if (named !== undefined && named.body.to !== to) return { refused: 'not_possible' };
  const inTime = log.results(command).length === 0;
  // This result is what stops it, also if the command itself is still to come from another box.
  const refused = { id: command, state: 'refused', code: 'cancelled' };
  return { entries: inTime ? [{ kind: 'command.result', body: refused }] : [], answer: { inTime } };
};

// What a command that may be done comes to. `open`: all commands without a result.
export const doCommand = (
  parts: SessionParts,
  command: Command,
  { open, ...its }: SessionsHere & { readonly open: readonly CommandEntry[] },
): Outcome => {
  const { to, name, args } = command;
  if (name === 'cancel' && commands.understands(name, args)) {
    return cancel(parts, command, args.command, open);
  }
  if (name === 'session.open' && commands.understands(name, args)) {
    if (!ids.isMember(to)) return { refused: 'not_possible' };
    const refused = whyNotTaken(args.message);
    return refused === undefined ? openSession(parts, command, args) : { refused };
  }
  if (ids.isSession(to)) return sessionCommands.toSession(parts, command, its);
  return { refused: sessionCommands.names.has(name) ? 'not_possible' : 'unsupported' };
};

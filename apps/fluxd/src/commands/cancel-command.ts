import type { Command } from '@flux/protocol';

import type { SessionParts } from '../session/session-parts.ts';
import type { CommandEntry } from './command-entry.ts';
import type { Outcome } from './outcome.ts';
import { withdraw } from './withdraw.ts';

// Withdraws the command with this id. `open`: all commands without a result.
export const cancelCommand = (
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

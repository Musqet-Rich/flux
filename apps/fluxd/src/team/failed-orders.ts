import type { Command } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { quotedName } from '../session/quoted-name.ts';
import { calledTo } from './called-to.ts';
import { isOnlyToKnow } from './is-only-to-know.ts';
import { team } from './team.ts';
import { timeOf } from './time-of.ts';
import type { FailedOrder } from './wake-facts.ts';

const aboutOf = (log: LogStore, { name, args, to }: Command): string => {
  if (name === 'session.open' && commands.understands(name, args)) {
    return `To open ${quotedName(args.title.slice(0, 120))}`;
  }
  const row = team.row(log, to);
  const target = row
    ? `the ${calledTo(log, row).name}, id ${to}`
    : `the session ${to}, which is not there`;
  return `${name === 'session.send' ? 'Your message to' : `\`${name}\` for`} ${target}`;
};

// The orders of this manager that came to nothing, and that it was not told of, the oldest first
// (6-director, 2 and 3.2).
export const failedOrders = (log: LogStore, manager: string): FailedOrder[] =>
  log.ordersNotTold(manager).map(({ command, result }) => ({
    id: command.body.id,
    at: timeOf(log, result),
    wakes: !isOnlyToKnow(command.body),
    about: aboutOf(log, command.body),
    code: result.body.code ?? undefined,
  }));

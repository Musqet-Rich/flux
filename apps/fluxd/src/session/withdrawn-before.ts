import type { CommandResult } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { quotedTitle } from './quoted-title.ts';

// The last ones, as those are the ones whose answer it may have missed.
const most = 20;

const cameOf = (result: CommandResult | undefined): string => {
  if (!result || result.state === 'started') return 'to be taken back as soon as this box can';
  if (result.state !== 'done') return 'refused, so it still stands';
  const isInTime = commands.isAnswer('cancel', result.answer) && result.answer.inTime;
  return isInTime
    ? 'withdrawn, its agent never got it'
    : 'too late, its agent was given it already';
};

// What the agent is told of the orders that it took back in a turn that was cut, as it may never have had
// the answer. Nothing if there are none.
export const withdrawnBefore = (
  log: LogStore,
  session: string,
  turn: string,
): string | undefined => {
  const asked = log.askedIn(session, turn);
  // What came of an order of the same turn is told with that.
  const isToldOf = new Set(asked.map(({ body }) => body.id));
  const all = asked.flatMap(({ body: { id, to, name, args } }) => {
    if (name !== 'cancel' || !commands.understands(name, args)) return [];
    if (isToldOf.has(args.command)) return [];
    const title = quotedTitle(team.row(log, to)?.title, ' ');
    return [`${args.command} to${title} id ${to} (${cameOf(log.results(id).at(-1)?.body)})`];
  });
  if (all.length === 0) return undefined;
  const left = all.length - most;
  const earlier = left > 0 ? `, and ${String(left)} before those` : '';
  return `In that turn you had asked to withdraw these orders: ${all.slice(-most).join(', ')}${earlier}.`;
};

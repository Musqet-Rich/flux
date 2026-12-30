import type { CommandResult } from '@flux/protocol';
import { commands, titleOf } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { quotedName } from './quoted-name.ts';
import { quotedTitle } from './quoted-title.ts';

const most = 20;

const cameOf = (result: CommandResult | undefined): string => {
  if (!result || result.state === 'started') return 'saved, and delivered as soon as this box can';
  return 'delivered';
};

// Withdrawn, or taken out of the queue in another way. Its agent never got it.
const isTakenOut = (log: LogStore, to: string, id: string): boolean =>
  log.values('queue', to).some(({ body }) => body.id === id && body.status === 'removed');

const isLost = (result: CommandResult | undefined): boolean =>
  result?.state === 'refused' || result?.state === 'failed';

// The last ones, as those are the ones whose answer it may have missed.
const listOf = (all: readonly string[]): string => {
  const left = all.length - most;
  const earlier = left > 0 ? `, and ${String(left)} before those` : '';
  return `${all.slice(-most).join(', ')}${earlier}.`;
};

// What the agent is told of the orders that it gave in a turn that was cut, as it may never have had the
// answer. Nothing if there are none.
export const sentBefore = (log: LogStore, session: string, turn: string): string | undefined => {
  const given: string[] = [];
  const lost: string[] = [];
  const takenOut: string[] = [];
  for (const { body } of log.askedIn(session, turn)) {
    const { id, to, name, args } = body;
    if (name !== 'session.send' || !commands.understands(name, args)) continue;
    const title = quotedTitle(team.row(log, to)?.title, ' ');
    const result = log.results(id).at(-1)?.body;
    const words = `${quotedName(titleOf(args.message.text))} to${title} id ${to}`;
    if (isLost(result)) lost.push(words);
    else if (isTakenOut(log, to, id)) takenOut.push(words);
    else given.push(`${words} (${cameOf(result)})`);
  }
  const words = [
    ...(given.length === 0
      ? []
      : [
          `In that turn you had given these orders already, so do not give them a second time: ${listOf(given)}`,
        ]),
    ...(lost.length === 0
      ? []
      : [
          `These orders of that turn were refused and did not arrive, so give one again if it is still wanted: ${listOf(lost)}`,
        ]),
    ...(takenOut.length === 0
      ? []
      : [
          `These orders of that turn were withdrawn or taken out of the queue, and never got to their agents: ${listOf(takenOut)}`,
        ]),
  ];
  return words.length === 0 ? undefined : words.join(' ');
};

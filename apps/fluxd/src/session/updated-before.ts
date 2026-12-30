import type { Command, CommandResult } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { quotedTitle } from './quoted-title.ts';

// The last ones, as those are the ones whose answer it may have missed.
const most = 20;

const askedOf = ({ name, args }: Command): string | undefined => {
  if (name === 'session.stop') return 'stop';
  if (name !== 'session.update' || !commands.understands(name, args)) return undefined;
  const { title, closed } = args;
  const place = closed === true ? 'close' : 'open';
  return [
    ...(typeof title === 'string' ? [`rename to${quotedTitle(title, ' ')}`] : []),
    ...(typeof closed === 'boolean' ? [place] : []),
  ].join(' and ');
};

const cameOf = (result: CommandResult | undefined): string => {
  if (!result) return 'to be done as soon as this box can';
  if (result.state === 'refused') return 'refused, so nothing came of it';
  // One that was closed is so from its first result on, whatever became of the rest.
  return 'done';
};

// What the agent is told of the sessions that it had stopped, renamed, closed or brought back in a turn
// that was cut, as it may never have had the answer. Nothing if there are none.
export const updatedBefore = (log: LogStore, session: string, turn: string): string | undefined => {
  const all = log.askedIn(session, turn).flatMap(({ body }) => {
    const asked = askedOf(body);
    if (asked === undefined) return [];
    const title = quotedTitle(team.row(log, body.to)?.title, ' ');
    const result = log.results(body.id).at(-1)?.body;
    return [`${asked}:${title} id ${body.to} (${cameOf(result)})`];
  });
  if (all.length === 0) return undefined;
  const left = all.length - most;
  const earlier = left > 0 ? `, and ${String(left)} before those` : '';
  return `In that turn you had asked for these changes to your team: ${all.slice(-most).join(', ')}${earlier}. Look with flux_read how each one stands before you ask for one again.`;
};

import type { CommandResult } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { quotedName } from './quoted-name.ts';

const most = 20;

const cameOf = (result: CommandResult | undefined): string => {
  if (!result || result.state === 'started') {
    return 'asked for, and opened as soon as this box can';
  }
  return result.state === 'done' && commands.isAnswer('session.open', result.answer)
    ? `open, its id is ${result.answer.session}`
    : 'refused, so it is not open';
};

// What the agent is told of the sessions that it had opened in a turn that was cut, as it may never have
// had the answer. Nothing if there are none.
export const openedBefore = (log: LogStore, session: string, turn: string): string | undefined => {
  const opened = log.askedIn(session, turn).flatMap(({ body: { id, name, args } }) => {
    if (name !== 'session.open' || !commands.understands(name, args)) return [];
    const result = log.results(id).at(-1)?.body;
    return [`${quotedName(args.title)} (${cameOf(result)})`];
  });
  if (opened.length === 0) return undefined;
  const more = opened.length > most ? `, and ${String(opened.length - most)} more` : '';
  return `In that turn you had asked for these sessions already, so do not open them a second time: ${opened.slice(0, most).join(', ')}${more}.`;
};

import type { KnownEntry } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

type Command = Extract<KnownEntry, { kind: 'command' }>;

export interface WhoStopped {
  // The latest that somebody did: stopped it, or had it go on after that.
  readonly did: 'stopped' | 'started';
  // The operator, or the id of a session.
  readonly by: string;
  // When it was asked for, by the clock of this box.
  readonly at: number;
}

const operator = 'operator';

// An app is the operator.
const byOf = ({ body: { by } }: Command): string =>
  by.startsWith('session:') ? by.slice('session:'.length) : operator;

const fieldIn = (args: unknown, name: string): unknown =>
  typeof args === 'object' && args !== null
    ? Object.entries(args).find(([key]) => key === name)?.[1]
    : undefined;

const isStart = ({ body: { name, args } }: Command): boolean =>
  name === 'session.continue' ||
  name === 'queue.now' ||
  (name === 'session.send' && fieldIn(args, 'onlyToKnow') !== true);

// Who stopped a session, or had it go on since: whichever came last. It stands in no field and is worked
// out from what was asked of the session (6-director, 3.3). Nothing if nobody did either.
//
// A manager and the operator may both stop one turn. The second Stop finds nothing to stop and is
// refused, but the operator wanted it all the same, and that counts.
export const whoStopped = (
  log: Pick<LogStore, 'commandsTo' | 'results' | 'toOurs'>,
  session: string,
): WhoStopped | undefined => {
  const last = (did: WhoStopped['did'], command: Command): WhoStopped => ({
    did,
    by: byOf(command),
    at: log.toOurs(ids.boxOf(command.log), command.time),
  });
  const alsoStopped = new Map<unknown, Command>();
  for (const command of log.commandsTo(session)) {
    const isStop = command.body.name === 'session.stop';
    if (!isStop && !isStart(command)) continue;
    const turn = fieldIn(command.body.args, 'turn');
    if (log.results(command.body.id).some(({ body }) => body.state === 'refused')) {
      if (isStop && byOf(command) === operator) alsoStopped.set(turn, command);
      continue;
    }
    if (!isStop) return last('started', command);
    return last('stopped', alsoStopped.get(turn) ?? command);
  }
  return undefined;
};

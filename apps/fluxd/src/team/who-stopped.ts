import type { Command } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

export interface StoppedBy {
  readonly who: 'operator' | 'manager';
  // Of that manager.
  readonly session?: string;
}

const prefix = 'session:';

const isRefused = (log: LogStore, id: string): boolean =>
  log.results(id).some(({ body }) => body.state === 'refused');

// Whether whoever sent this wants the session to go on.
const goesOn = ({ name, args }: Command): boolean => {
  if (name === 'session.continue' || name === 'queue.now') return true;
  return name === 'session.send' && commands.understands(name, args) && args.onlyToKnow !== true;
};

const turnOf = ({ name, args }: Command): string | undefined =>
  name === 'session.stop' && commands.understands(name, args) ? args.turn : undefined;

// Who stopped a session that nobody has told to go on since (6-director, 3.3), worked out from the
// commands to it. `stopping`: a turn whose end as stopped is only being written. If its manager and the
// operator stopped the same turn, the second Stop was refused, as nothing was left to stop. The
// operator's counts all the same, however that turn ended, or that manager could start it again.
export const whoStopped = (
  log: LogStore,
  session: string,
  stopping?: string,
): StoppedBy | undefined => {
  const isStopped = (turn: string): boolean =>
    turn === stopping ||
    log.turns(session).some(({ body }) => body.turn === turn && body.how === 'stopped');
  const all = log.commandsTo(session);
  const isByManager = (turn: string): boolean =>
    all.some(
      ({ body }) => body.by.startsWith(prefix) && turnOf(body) === turn && !isRefused(log, body.id),
    );
  let manager: StoppedBy | undefined;
  for (const { body } of all) {
    const refused = isRefused(log, body.id);
    if (!refused && goesOn(body)) break;
    const turn = turnOf(body);
    if (turn === undefined) continue;
    const isManager = body.by.startsWith(prefix);
    if (!isManager && (!refused || isStopped(turn) || isByManager(turn)))
      return { who: 'operator' };
    if (isManager && !refused)
      manager ??= { who: 'manager', session: body.by.slice(prefix.length) };
  }
  return manager;
};

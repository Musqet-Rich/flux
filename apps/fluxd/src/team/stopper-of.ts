import { commands } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { sinceTurn } from './since-turn.ts';

const prefix = 'session:';

// Who asked for the Stop of this turn: the operator, if they did as well, or else the session that did.
// Nothing if nobody did. For a report that tells of a Stop, whatever came after that.
export const stopperOf = (log: LogStore, session: string, turn: string): string | undefined => {
  const by = [...sinceTurn.commands(log, session, turn)].flatMap(({ body }) => {
    const { name, args } = body;
    const isIt = name === 'session.stop' && commands.understands(name, args) && args.turn === turn;
    return isIt ? [body.by] : [];
  });
  if (by.some((one) => !one.startsWith(prefix))) return 'operator';
  return by[0]?.slice(prefix.length);
};

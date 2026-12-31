import { randomUUID } from 'node:crypto';

import type { Draft, LogStore } from '../src/log/log-store.ts';
import { APP, BOX } from './box-log.ts';

// Writes so many sessions as if they had been opened by this session, or by an app if that is left out.
// Gives back their ids.
export const openedBy = (log: LogStore, by: string | undefined, many: number): string[] => {
  const sessions = Array.from({ length: many }, () => `${BOX}-${randomUUID()}`);
  log.append(
    sessions.flatMap((session): Draft[] => {
      const id = randomUUID();
      const args = { agent: 'claude', title: 'x', message: { text: 'x' }, reportsTo: null };
      const who = by === undefined ? { by: `app:${APP}` } : { by: `session:${by}`, term: 1 };
      return [
        { kind: 'command', body: { id, to: BOX, name: 'session.open', args, until: 1, ...who } },
        { kind: 'session.created', session, body: args },
        { kind: 'command.result', body: { id, state: 'done', answer: { session } } },
      ];
    }),
  );
  return sessions;
};

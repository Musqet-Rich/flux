import { changeValue } from '../src/commands/change-value.ts';
import type { LogStore } from '../src/log/log-store.ts';
import { APP } from './box-log.ts';

// Gives a session this name as an app does for the operator, who sees the one it has now.
export const renameIn = (log: LogStore, session: string, title: string): void => {
  const kind = 'session.mark';
  const force = log.values(kind, session).find(({ body }) => body.name === 'title');
  const change = { kind, session, body: { name: 'title', value: title } } as const;
  const verdict = changeValue(
    { log, now: () => 1000 },
    { ...change, stamp: force?.stamp ?? null },
    `app:${APP}`,
  );
  if (!('body' in verdict)) throw new TypeError(JSON.stringify(verdict));
  log.append([{ kind, session, body: verdict.body }]);
};

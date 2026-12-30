import type { SessionRow } from '@flux/protocol';
import { onTestFinished } from 'vitest';

import { sessionRows } from '../src/answers/session-rows.ts';
import type { Draft, LogStore } from '../src/log/log-store.ts';
import { BOX, boxLog } from './box-log.ts';
import { tempFolder } from './temp-folder.ts';

export interface TeamWorld {
  readonly log: LogStore;
  // Writes a session as if it had been opened, whatever may be opened. Gives back its id.
  readonly add: (name: string, reportsTo?: string, agent?: string) => string;
  // The same for many at once, in one write.
  readonly addAll: (names: readonly string[], reportsTo: string) => void;
  readonly direct: (session: string | null) => void;
  readonly settle: (session: string) => void;
  readonly erase: (session: string) => void;
  readonly row: (session: string) => SessionRow;
}

const idOf = (name: string): string => `${BOX}-${name.replaceAll(/[^a-z]/gu, '-')}`;

const created = (name: string, reportsTo: string | null, agent = 'claude'): Draft => ({
  kind: 'session.created',
  session: idOf(name),
  body: { agent, title: name, message: { text: name }, reportsTo },
});

// What writes a team into this log.
export const teamIn = (log: LogStore): Omit<TeamWorld, 'log'> => ({
  add: (name, reportsTo, agent) => {
    log.append([created(name, reportsTo ?? null, agent)]);
    return idOf(name);
  },
  addAll: (names, reportsTo) => {
    log.append(names.map((name) => created(name, reportsTo)));
  },
  direct: (value) => {
    log.append([{ kind: 'setting', body: { name: 'director', value } }]);
  },
  settle: (session) => {
    const turn = log.values('session.state', session)[0]?.body.turn?.id ?? null;
    const value = { place: 'settled', turn, at: 1000 };
    log.append([{ kind: 'session.mark', session, body: { name: 'place', value } }]);
  },
  erase: (session) => {
    log.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  },
  row: (session) => sessionRows(log, session)[0] as SessionRow,
});

export const teamWorld = async (): Promise<TeamWorld> => {
  const { store } = boxLog(await tempFolder(), () => 1000);
  onTestFinished(store.close);
  return { log: store, ...teamIn(store) };
};

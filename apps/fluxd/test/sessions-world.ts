import type { EntryBodies } from '@flux/protocol';
import { randomUUID } from 'node:crypto';
import { setImmediate as round } from 'node:timers/promises';
import { onTestFinished } from 'vitest';

import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { BoxSessionsOptions } from '../src/box-sessions.ts';
import { boxSessions } from '../src/box-sessions.ts';
import type { Draft, LogStore } from '../src/log/log-store.ts';
import type { Box } from '../src/open-box.ts';
import { openBox } from '../src/open-box.ts';
import { say } from './running-agent.ts';
import { tempFolder } from './temp-folder.ts';

export const secret = 'words that only the two of us know';
const agent = scriptedAgent((messages) => messages.map(({ text }) => say(`re: ${text}`)));

export interface SessionsWorld {
  box: Box;
  store: LogStore;
  warnings: string[];
  // As `boxSessions` does it, with another store if need be.
  run: (options?: Partial<BoxSessionsOptions>) => () => Promise<void>;
  // An order to open a session, with its id.
  order: (more?: Partial<EntryBodies['command']>) => [string, Draft];
  // The titles of the sessions that were opened, once all that is due is done.
  opened: () => Promise<unknown[]>;
  results: (id: string) => string[];
}

// A box whose sessions are not run yet, with the scripted agent.
export const sessionsWorld = async (): Promise<SessionsWorld> => {
  const folder = await tempFolder();
  const box = await openBox(folder, () => 1000);
  const { store } = box.log;
  const warnings: string[] = [];
  onTestFinished(box.close);
  return {
    box,
    store,
    warnings,
    run: (options = {}) => {
      const close = boxSessions({
        self: box.id,
        store,
        members: box.members,
        agents: new Map([['claude', { agent, ownModel: 'large' }]]),
        signIn: () => ({ env: {}, agreed: { beside: [] } }),
        reposFolder: folder,
        features: [],
        live: () => {},
        now: () => 1000,
        warn: (sentence) => {
          warnings.push(sentence);
        },
        ...options,
      });
      onTestFinished(close);
      return close;
    },
    order: (more = {}) => {
      const id = more.id ?? randomUUID();
      const args = { agent: 'claude', title: secret, message: { text: secret } };
      const by = `app:${'an-app'.padEnd(22, '_')}`;
      const body = { id, to: box.id, name: 'session.open', args, by, until: 60_000, ...more };
      return [id, { kind: 'command', body }];
    },
    opened: async () => {
      // All that is put off is put off by a microtask only.
      await round();
      return store.values('session.created').map(({ body }) => body.title);
    },
    results: (id) => store.results(id).map(({ body }) => body.state),
  };
};

// The first session of a box, as an app sees it. Not a test itself.
import type { SessionRow } from '@flux/protocol';

import type { BoxAccount } from '../../src/new/box-accounts.ts';
import { boxAnswers } from '../../src/chat/box-answers.ts';
import { whyWaits } from '../../src/chat/why-waits.ts';
import type { Connection } from '../../src/connection/connection.ts';
import type { Value } from '../../src/connection/value-list.ts';
import { reached } from '../reached.ts';
import { answersIn } from './in-session.ts';

export interface FirstSession {
  row: () => SessionRow | undefined;
  send: (text: string) => void;
  waitsFor: (why: string) => Promise<void>;
  // What its chat says of why it waits, before any message of it is there.
  whyText: () => string | undefined;
  // Until the agent has said this.
  says: (text: string) => Promise<void>;
  // Picks the first account that its chat offers, and gives that back.
  pick: () => Promise<BoxAccount | undefined>;
}

export const firstSession = (connection: Connection): FirstSession => {
  const row = (): SessionRow | undefined => connection.sessions.now().sessions[0];
  const id = (): string => String(row()?.session);
  return {
    row,
    send: (text) => {
      connection.command('session.send', id(), { message: { text }, mode: 'steer' });
    },
    waitsFor: async (why) => {
      await reached(connection.sessions, ({ sessions }) => sessions[0]?.state?.why === why);
    },
    whyText: () => {
      const { state, owner = '', agent = '', queued = 0 } = row() ?? {};
      return whyWaits({ state, owner, agent }, connection.values.now().values, 0, queued > 0)?.text;
    },
    says: async (text) => {
      await reached(connection.sessions, ({ sessions }) => sessions.length > 0);
      await reached(connection.follow(id()), (view) => answersIn(view).includes(text));
    },
    pick: async () => {
      const { state, owner = '', agent = '' } = row() ?? {};
      const offered = (values: readonly Value[]): readonly BoxAccount[] =>
        whyWaits({ state, owner, agent }, values, 0)?.accounts ?? [];
      await reached(connection.values, ({ values }) => offered(values).length > 0);
      const [first] = offered(connection.values.now().values);
      boxAnswers(connection).give(`box/${owner}/current`, String(first?.id), {
        seen: null,
        asked: '',
      });
      return first;
    },
  };
};

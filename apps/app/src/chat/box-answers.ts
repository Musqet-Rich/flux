import type { SignInAnswer } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

// `code`: why it was not saved.
export type AnswerState = { is: 'sent' } | { is: 'failed'; code: string };

export interface BoxAnswers {
  // How the answers stand that are not saved, by the name of their setting.
  standing: Watched<ReadonlyMap<string, AnswerState>>;
  // `seen`: the stamp of the value that the operator had in sight, so that a later one stands.
  give: (setting: string, value: SignInAnswer | string, seen: number | null) => void;
}

// What the operator says about the accounts of a box. Its box looks again by itself then.
export const boxAnswers = ({ set }: Pick<Connection, 'set'>): BoxAnswers => {
  const standing = watched<ReadonlyMap<string, AnswerState>>(new Map());

  const stands = (setting: string, state?: AnswerState): void => {
    const others = [...standing.now()].filter(([name]) => name !== setting);
    standing.set(new Map(state === undefined ? others : [...others, [setting, state]]));
  };
  const save = async (...[name, value, stamp]: Parameters<BoxAnswers['give']>): Promise<void> => {
    stands(name, { is: 'sent' });
    try {
      await set({ kind: 'setting', body: { name, value }, stamp });
      stands(name);
    } catch (error) {
      stands(name, { is: 'failed', code: error instanceof AskError ? error.code : 'unknown' });
    }
  };

  return {
    standing,
    give: (setting, value, seen) => {
      if (standing.now().get(setting)?.is !== 'sent') void save(setting, value, seen);
    },
  };
};

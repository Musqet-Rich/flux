import type { SignInAnswer } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

// `code`: why it was not saved. `asked`: which question that was, as the same thing can be asked
// anew later.
export type AnswerState = { is: 'sent' } | { is: 'failed'; code: string; asked: string };

export interface InSight {
  // The stamp of the value that the operator had in sight, so that a later one stands.
  seen: number | null;
  // Which question it answers.
  asked: string;
}

export interface BoxAnswers {
  // How the answers stand that are not saved, by the name of their setting.
  standing: Watched<ReadonlyMap<string, AnswerState>>;
  give: (setting: string, value: SignInAnswer | string, inSight: InSight) => void;
}

// What the operator says about the accounts of a box. Its box looks again by itself then.
export const boxAnswers = ({ set }: Pick<Connection, 'set'>): BoxAnswers => {
  const standing = watched<ReadonlyMap<string, AnswerState>>(new Map());

  const stands = (setting: string, state?: AnswerState): void => {
    const others = [...standing.now()].filter(([name]) => name !== setting);
    standing.set(new Map(state === undefined ? others : [...others, [setting, state]]));
  };
  const save = async (
    ...[name, value, { seen, asked }]: Parameters<BoxAnswers['give']>
  ): Promise<void> => {
    stands(name, { is: 'sent' });
    try {
      await set({ kind: 'setting', body: { name, value }, stamp: seen });
      stands(name);
    } catch (error) {
      const code = error instanceof AskError ? error.code : 'unknown';
      stands(name, { is: 'failed', code, asked });
    }
  };

  return {
    standing,
    give: (setting, value, inSight) => {
      if (standing.now().get(setting)?.is !== 'sent') void save(setting, value, inSight);
    },
  };
};

import type { BoxRepo } from '@flux/protocol';
import { useEffect, useState } from 'react';

import { AskError } from '../connection/ask-error.ts';
import type { AppParts } from '../page/app-parts.ts';

// What a box says of the repos it has.
export type BoxRepos =
  | { is: 'asking' }
  // `isCut`: there may be more.
  | { is: 'there'; repos: readonly BoxRepo[]; isCut: boolean }
  | { is: 'failed'; code: string };

const asking: BoxRepos = { is: 'asking' };

const reposOf = async (
  connection: Pick<AppParts['connection'], 'ask'>,
  box: string,
): Promise<BoxRepos> => {
  try {
    const { repos, cut } = await connection.ask('box.repos', {}, box);
    return { is: 'there', repos, isCut: cut === true };
  } catch (error) {
    return { is: 'failed', code: error instanceof AskError ? error.code : 'unknown' };
  }
};

// Asks a box for its repos, and once more for each `again`. Without a box it asks nobody.
export const useBoxRepos = (
  { connection }: Pick<AppParts, 'connection'>,
  box: string | undefined,
): { repos: BoxRepos; again: () => void } => {
  const [tries, setTries] = useState(0);
  const key = `${String(box)} ${String(tries)}`;
  const [heard, setHeard] = useState<{ key: string; repos: BoxRepos }>();
  useEffect(() => {
    let isMeant = box !== undefined;
    const ask = async (to: string): Promise<void> => {
      const repos = await reposOf(connection, to);
      if (isMeant) setHeard({ key, repos });
    };
    if (box !== undefined) void ask(box);
    return () => {
      isMeant = false;
    };
  }, [connection, box, key]);
  return {
    // What another box said is not for this one.
    repos: heard?.key === key ? heard.repos : asking,
    again: () => {
      setTries((count) => count + 1);
    },
  };
};

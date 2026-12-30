import type { ChangedFile } from '@flux/protocol';

import type { PathBytes } from './path-text.ts';

export type Counts = Pick<ChangedFile, 'added' | 'removed' | 'binary'>;

// What `git diff --numstat -z` says of each path, also if it was cut off somewhere.
export const readCounts = (said: string): Map<PathBytes, Counts> => {
  const words = said.split('\0').slice(0, -1);
  const counts = new Map<PathBytes, Counts>();
  let at = 0;
  while (at < words.length) {
    const [, added, removed, only] = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/u.exec(words[at] ?? '') ?? [];
    // With two names they stand behind it, the old one first.
    const path = only === '' ? words[at + 2] : only;
    at += only === '' ? 3 : 1;
    if (path !== undefined) {
      counts.set(
        path,
        added === '-' ? { binary: true } : { added: Number(added), removed: Number(removed) },
      );
    }
  }
  return counts;
};

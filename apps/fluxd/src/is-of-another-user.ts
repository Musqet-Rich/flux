import type { Stats } from 'node:fs';

// Whoever owns a folder can open it up again and read what is in it. Not on Windows, which has no
// such owner.
export const isOfAnotherUser = ({ uid }: Pick<Stats, 'uid'>): boolean => {
  const own = process.getuid?.();
  return own !== undefined && uid !== own;
};

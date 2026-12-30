import type { Git } from '../repos/open-git.ts';
import { ignoredNames } from './ignored-names.ts';
import type { Found } from './in-folder.ts';
import { inFolder } from './in-folder.ts';

// Rejects if git ignores it. A repo inside another says nothing of that one's rules, so each on the
// way is asked for in the one it is in.
export const mustBeShown = async (
  git: Git,
  folder: string,
  { parts, repos }: Pick<Found, 'parts' | 'repos'>,
  until: number,
): Promise<void> => {
  const depths = [...repos, parts.length].filter((depth) => depth > 0);
  const ignored = await Promise.all(
    depths.map((depth) => {
      const names = parts.slice(depth - 1, depth);
      return ignoredNames(git, { folder, parts: parts.slice(0, depth - 1), names }, until);
    }),
  );
  if (ignored.some(({ size }) => size > 0)) throw inFolder.gone();
};

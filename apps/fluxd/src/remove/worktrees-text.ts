import { linesOf } from './lines-of.ts';
import { stayingText } from './staying-text.ts';
import type { LeftInGit, WorktreesTaken } from './take-worktrees.ts';
import { typedPath } from './typed-path.ts';
import { visible } from './visible.ts';

// fluxd has locked its worktrees, so git asks for both.
const linesFor = ({ folder, inGit }: LeftInGit): string[] => {
  if (inGit === undefined) return [];
  const [repo, at] = [typedPath(inGit.repo), typedPath(inGit.at)];
  return repo === undefined || at === undefined
    ? [
        `  (none for ${visible(folder)}, as its path or that of its repo has signs in it that cannot be typed)`,
      ]
    : ['unlock', inGit.isHalfMade === true ? 'remove --force' : 'remove'].map(
        (word) => `  git --git-dir=${repo} worktree ${word} ${at}`,
      );
};

const withLines = (all: readonly LeftInGit[], head: string): string[] => {
  const lines = all.flatMap((one) => linesFor(one));
  return lines.length === 0 ? [] : [head, ...lines];
};

// Whoever deletes the folder of all of them deletes what is on a disk that is mounted anywhere in it.
const byHand = ({ staying, hasDisk }: WorktreesTaken, top: string): string[] => {
  if (staying.length === 0) return [];
  const folder = visible(top);
  return [
    hasDisk
      ? `First take every other disk out of ${folder} (unmount it), or what is on it is deleted too. Then, once nothing in it is needed, delete it yourself, with what is left in it.`
      : `Once none of it is needed, delete ${folder} yourself, with what is left in it.`,
  ];
};

// What became of the worktrees. Said before the box goes, as nobody could say it after that.
export const worktreesText = (taken: WorktreesTaken, top: string): string[] => {
  const { staying, untold } = taken;
  const later = withLines(
    staying.filter(({ disk }) => disk === undefined),
    'Once you have saved that work, these take them away, two lines for each:',
  );
  const laterWithDisk = withLines(
    staying.filter(({ disk }) => disk !== undefined),
    'Once the disk is out and any work in them is saved, these take them away, two lines for each:',
  );
  return [
    ...stayingText.plain(staying),
    ...later,
    ...stayingText.withDisk(staying),
    ...laterWithDisk,
    ...(later.length + laterWithDisk.length === 0
      ? []
      : ['If git says that one has submodules, type --force behind "remove" in its second line.']),
    ...byHand(taken, top),
    ...linesOf(
      'These worktrees are gone, but git could not be told, such as when a disk is not connected:',
      untold.map(({ folder }) => folder),
    ),
    ...withLines(untold, 'Once their repo is there, these tell it, two lines for each:'),
  ];
};

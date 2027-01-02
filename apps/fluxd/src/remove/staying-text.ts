import { linesOf } from './lines-of.ts';
import type { StaysThere } from './stays-there.ts';

const shown = ({ folder, why, disk }: StaysThere): string => {
  if (disk === undefined) return `${folder}: ${why}`;
  return `${folder}: ${disk.includes(why) ? disk : `${why} ${disk}`}`;
};

// Those with work in them, and apart from them those with another disk, whatever else keeps them: whoever
// deletes such a one, by hand or with git, deletes what is on that disk.
const plain = (all: readonly StaysThere[]): string[] =>
  linesOf(
    'These worktrees stay, as work in them may be nowhere else:',
    all.filter(({ disk }) => disk === undefined).map((one) => shown(one)),
  );

const withDisk = (all: readonly StaysThere[]): string[] => {
  const lines = linesOf(
    'These worktrees stay, and another disk is mounted in them, or may be:',
    all.filter(({ disk }) => disk !== undefined).map((one) => shown(one)),
  );
  return lines.length === 0
    ? []
    : [
        ...lines,
        'Take that disk out (unmount it) before you delete anything there, by hand or with git. Else what is on the disk is deleted too.',
      ];
};

export const stayingText = { plain, withDisk } as const;

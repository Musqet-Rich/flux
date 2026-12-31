import type { BoxInfo } from '@flux/protocol';

import { timeAgo } from '../list/time-ago.ts';

const since = (at: number, now: number): string => {
  const ago = timeAgo(at, now);
  return ago === 'now' ? 'just now' : `${ago} ago`;
};

// What the operator should know of a box as a whole, by what it said last.
export const boxWorryTexts = (info: BoxInfo | undefined, now: number): string[] => {
  const { diskLow, opensRefused } = info ?? {};
  return [
    ...(typeof diskLow === 'number'
      ? [
          `Little disk space is left. This was seen first ${since(diskLow, now)}. Make room on this computer: with less than 256 MB Flux takes no files and keeps no details, and on a full disk its agents stop.`,
        ]
      : []),
    ...(typeof opensRefused === 'number'
      ? [
          `Agents here opened as many new sessions within 24 hours as they may, and were refused another one ${since(opensRefused, now)}. You can still open sessions yourself. See whether one of them opens sessions without end.`,
        ]
      : []),
  ];
};

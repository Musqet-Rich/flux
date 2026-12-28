import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

export interface Notice {
  text: string;
  undo?: (() => void) | undefined;
}

// One notice at a time: a new one takes the place of the last.
export interface NoticeBoard extends Watched<Notice | null> {
  // For a few seconds.
  show: (notice: Notice) => void;
  // Until there is another.
  keep: (notice: Notice) => void;
  clear: () => void;
}

const shownFor = 5000;

export const noticeBoard = (): NoticeBoard => {
  const notice = watched<Notice | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const put = (next: Notice | null): void => {
    clearTimeout(timer);
    notice.set(next);
  };
  return {
    now: notice.now,
    watch: notice.watch,
    show: (next) => {
      put(next);
      timer = setTimeout(() => {
        notice.set(null);
      }, shownFor);
    },
    keep: put,
    clear: () => {
      put(null);
    },
  };
};

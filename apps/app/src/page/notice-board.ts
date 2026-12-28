import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

export interface Notice {
  text: string;
  undo?: (() => void) | undefined;
  // Something was not done. It stays for its time, also when there is another.
  isRefusal?: boolean;
}

// A new notice takes the place of the last one, but not of a refusal, which has to be read.
export interface NoticeBoard extends Watched<readonly Notice[]> {
  // For a few seconds.
  show: (notice: Notice) => void;
  // Until there is another.
  keep: (notice: Notice) => void;
  take: (notice: Notice) => void;
}

const shownFor = 5000;

export const noticeBoard = (): NoticeBoard => {
  const notices = watched<readonly Notice[]>([]);
  const keep = (next: Notice): void => {
    const before = notices.now().filter((one) => one.isRefusal === true && one.text !== next.text);
    notices.set([...before, next]);
  };
  // Only this one, so that its time cannot take a later one away.
  const take = (notice: Notice): void => {
    if (notices.now().includes(notice)) {
      notices.set(notices.now().filter((one) => one !== notice));
    }
  };
  return {
    now: notices.now,
    watch: notices.watch,
    show: (next) => {
      keep(next);
      setTimeout(() => {
        take(next);
      }, shownFor);
    },
    keep,
    take,
  };
};

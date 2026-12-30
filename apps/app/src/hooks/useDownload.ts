import type { Download, Wanted } from '../files/downloads.ts';
import { Downloads } from '../files/downloads.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface DownloadHere {
  // Nothing if this page has not been asked for it.
  now: Download | undefined;
  isBusy: boolean;
  // Loads it, or keeps it if it is all here.
  press: () => void;
  stop: () => void;
}

const busy: ReadonlySet<string | undefined> = new Set(['queued', 'going', 'waits']);

// How it stands with the download of one file, wherever on the page it was begun.
export const useDownload = (
  { downloads }: Pick<AppParts, 'downloads'>,
  file: Wanted,
): DownloadHere => {
  const now = useWatched(downloads).get(Downloads.keyOf(file));
  return {
    now,
    isBusy: busy.has(now?.state),
    press: () => {
      if (now?.state === 'ready') void downloads.save(file);
      else downloads.start(file);
    },
    stop: () => {
      downloads.stop(file);
    },
  };
};

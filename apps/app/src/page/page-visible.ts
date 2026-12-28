import type { Watched } from '../connection/watched.ts';

// Whether the page is on screen, and not behind another or on a phone that is locked.
export const pageVisible = (
  page: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>,
): Watched<boolean> => ({
  now: () => page.visibilityState === 'visible',
  watch: (changed) => {
    page.addEventListener('visibilitychange', changed);
    return () => {
      page.removeEventListener('visibilitychange', changed);
    };
  },
});

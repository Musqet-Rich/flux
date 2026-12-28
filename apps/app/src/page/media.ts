import type { Watched } from '../connection/watched.ts';

// Whether a media query holds, and when that changes.
export const media = (query: string): Watched<boolean> => {
  const list = matchMedia(query);
  return {
    now: () => list.matches,
    watch: (changed) => {
      list.addEventListener('change', changed);
      return () => {
        list.removeEventListener('change', changed);
      };
    },
  };
};

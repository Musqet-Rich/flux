import type { Ref } from 'vue';
import { onScopeDispose, ref } from 'vue';

// Whether a media query matches, read through the browser so a window resized across the line
// switches layout live. A runtime without `matchMedia` (a test's DOM) counts as not matching.
export const useMedia = (query: string): Ref<boolean> => {
  const matches = ref(false);
  if (typeof matchMedia !== 'function') return matches;
  const media = matchMedia(query);
  matches.value = media.matches;
  const onChange = (event: MediaQueryListEvent): void => {
    matches.value = event.matches;
  };
  media.addEventListener('change', onChange);
  onScopeDispose(() => {
    media.removeEventListener('change', onChange);
  });
  return matches;
};

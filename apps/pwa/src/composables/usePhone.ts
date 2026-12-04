import type { ComputedRef } from 'vue';
import { computed } from 'vue';

import { useMedia } from './useMedia.ts';

// Whether the screen is a phone's (ADR 0042 § 17): under 48rem of the browser's default font
// size, 768px, the header is the tree button, the open session's title and the global buttons,
// and the tree is a drawer. Wider screens keep their own header. A runtime without `matchMedia`
// counts as a phone, the layout every screen can hold.
export const usePhone = (): ComputedRef<boolean> => {
  const wide = useMedia('(min-width: 48rem)');
  return computed(() => !wide.value);
};

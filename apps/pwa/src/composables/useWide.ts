import type { Ref } from 'vue';

import { useMedia } from './useMedia.ts';

// Whether the screen is wide enough for a side pane beside the chat (ADR 0033): 64rem of the
// browser's default font size, 1024px, since a media query's rem is the browser's and not the
// app's: a laptop, a desktop window or a tablet held sideways, never a phone. A runtime without
// `matchMedia` (a test's DOM) counts as narrow, the layout every screen has.

export const useWide = (): Ref<boolean> => useMedia('(min-width: 64rem)');

import type { Ref } from 'vue';
import { ref, watch } from 'vue';

import type { SyncStorage } from '../browser-storage.ts';
import { browserStorage } from '../browser-storage.ts';

// Whether the wide screen's session sidebar is folded to its rail (ADR 0042 § 17): the
// device's own, never sent to the box, and like the appearance kept in `localStorage`, read
// synchronously, so a folded sidebar does not open for a moment on every launch.

const storageKey = 'flux.sidebarFolded';

export const useSidebarFold = (storage: SyncStorage = browserStorage): Ref<boolean> => {
  const folded = ref(storage.getItem(storageKey) === 'true');
  watch(
    folded,
    (on) => {
      storage.setItem(storageKey, String(on));
    },
    { flush: 'sync' },
  );
  return folded;
};

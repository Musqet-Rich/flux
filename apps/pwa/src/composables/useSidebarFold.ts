import type { Ref } from 'vue';
import { ref, watch } from 'vue';

import type { SyncStorage } from '../appearance/appearance.ts';

// Whether the wide screen's session sidebar is folded to its rail (ADR 0042 § 17): the
// device's own, never sent to the box, and like the appearance kept in `localStorage`, read
// synchronously, so a folded sidebar does not open for a moment on every launch. A storage
// that refuses (a private window's quota) leaves the choice for this page's life.

const storageKey = 'flux.sidebarFolded';

const browser: SyncStorage = {
  getItem: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Nothing to do: the fold holds until the page goes.
    }
  },
};

export const useSidebarFold = (storage: SyncStorage = browser): Ref<boolean> => {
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

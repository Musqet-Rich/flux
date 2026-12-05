// The slice of `window.localStorage` used; tests hand in a map.
export interface SyncStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

// The device's own small choices in `localStorage` (the appearance, the sidebar's fold, an app
// update put off), read synchronously. Storage a browser refuses (a locked-down private mode,
// a full quota) reads as nothing chosen and forgets each choice at once: it holds for this
// page's life, and the app is complete without it.
export const browserStorage: SyncStorage = {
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
      // Nothing to do: see above.
    }
  },
};

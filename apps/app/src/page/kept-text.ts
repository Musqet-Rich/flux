// A short text that this device keeps under a name.
export interface KeptText {
  now: () => string | null;
  set: (text: string) => void;
}

// A browser can be set to keep nothing, and then it throws at each try. The text is then gone with
// the page.
export const keptText = (page: Pick<Window, 'localStorage'>, name: string): KeptText => ({
  now: () => {
    try {
      return page.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  set: (text) => {
    try {
      page.localStorage.setItem(name, text);
    } catch {
      // Then not.
    }
  },
});

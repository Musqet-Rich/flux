import { buildStamp } from '@flux/protocol';

// The app as its address serves it now.
export interface ServedApp {
  // The version of the one that is open.
  own: string;
  // Of the one that is served, or nothing if that cannot be known.
  version: () => Promise<string | undefined>;
  // Whether this browser would keep that text for the next page.
  keeps: (written: string) => boolean;
  // Loads it in place of the one that is open. `written` is what the next page is to have.
  load: (written: () => string) => void;
  // What the page before this one left for it, once.
  written: () => string | undefined;
}

const name = 'flux.written';

const versionIn = (said: unknown): string | undefined =>
  typeof said === 'object' && said !== null && 'version' in said && typeof said.version === 'string'
    ? said.version
    : undefined;

type Page = Pick<Window, 'fetch' | 'sessionStorage' | 'location' | 'addEventListener'>;

// The relay serves the app, comes from the same release, and says which one that is.
export const servedApp = (page: Page): ServedApp => {
  let keep: (() => string) | undefined;
  const leaving = (): void => {
    try {
      if (keep) page.sessionStorage.setItem(name, keep());
    } catch {
      // A browser can be set to keep nothing.
    }
  };
  return {
    own: buildStamp.version,
    version: async (): Promise<string | undefined> => {
      try {
        const answer = await page.fetch('/healthz', { cache: 'no-store' });
        return answer.ok ? versionIn(await answer.json()) : undefined;
      } catch {
        return undefined;
      }
    },
    keeps: (written): boolean => {
      try {
        page.sessionStorage.setItem(name, written);
        // Somebody may stay, and then it would come back at a later reload.
        page.sessionStorage.removeItem(name);
        return true;
      } catch {
        return false;
      }
    },
    // Kept only as the page goes: the browser may ask, and then the person may stay and write on.
    load: (written) => {
      if (keep === undefined) page.addEventListener('pagehide', leaving);
      keep = written;
      page.location.reload();
    },
    written: (): string | undefined => {
      try {
        const text = page.sessionStorage.getItem(name) ?? undefined;
        page.sessionStorage.removeItem(name);
        return text;
      } catch {
        return undefined;
      }
    },
  };
};

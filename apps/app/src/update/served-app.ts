import { buildStamp } from '@flux/protocol';

// The app as its address serves it now.
export interface ServedApp {
  // The version of the one that is open.
  own: string;
  // Of the one that is served, or nothing if that cannot be known.
  version: () => Promise<string | undefined>;
  // Whether this browser would keep that text for the next page.
  keeps: (written: string) => boolean;
  // Loads it in place of the one that is open.
  load: () => void;
  // What the next page in this tab is to have, asked as this one goes, whoever loads it anew. Nothing:
  // there is nothing to hand on. Only what was given here last counts.
  handOn: (written: () => string | undefined) => void;
  // What the page before this one left for it, once.
  written: () => string | undefined;
}

const name = 'flux.written';

const versionIn = (said: unknown): string | undefined =>
  typeof said === 'object' && said !== null && 'version' in said && typeof said.version === 'string'
    ? said.version
    : undefined;

type Page = Pick<Window, 'fetch' | 'sessionStorage' | 'location' | 'addEventListener'>;

const leave = (page: Page, text?: string): void => {
  try {
    // First, or what was left before would stay if there is no room for this.
    page.sessionStorage.removeItem(name);
    if (text !== undefined) page.sessionStorage.setItem(name, text);
  } catch {
    // A browser can be set to keep nothing.
  }
};

const keepFrom = (page: Page, written: () => string | undefined): void => {
  page.addEventListener('pagehide', () => {
    leave(page, written());
  });
  // Somebody may come back to this very page, which has all of it still.
  page.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) leave(page);
  });
};

// The relay serves the app, comes from the same release, and says which one that is.
export const servedApp = (page: Page): ServedApp => {
  let keep: (() => string | undefined) | undefined;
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
    load: () => {
      page.location.reload();
    },
    // Kept only as the page goes, so that what was sent or deleted until then is never in it. And a tab
    // that is made as a copy of this one finds nothing.
    handOn: (written) => {
      if (keep === undefined) keepFrom(page, () => keep?.());
      keep = written;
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

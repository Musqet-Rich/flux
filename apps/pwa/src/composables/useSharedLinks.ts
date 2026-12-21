import { computed } from 'vue';

import type { SharedLinks } from '../markdown/render-markdown.ts';
import { sharedLinks } from '../markdown/shared-links.ts';
import type { SharedTarget } from '../markdown/shared-path.ts';
import type { Route } from '../router/create-router.ts';
import { route } from '../router/route.ts';
import type { Store } from '../store/create-store.ts';
import { useWhenConnected } from './useWhenConnected.ts';

// A path into the shared folder anywhere in a session's chat opens the file (or folder) in the
// panel's Shared tab (ADR 0063 § 9.3): the session's screens call this to provide the links to
// every bubble and report under them. The root comes with the box's `shared.*` answers; it is
// asked for once the link is up, so a chat opened first still links its paths.

const sharedRoute = (session: string, t: SharedTarget): Route => {
  if (t.dir) return { name: 'shared', session, path: t.path };
  const cut = t.path.lastIndexOf('/');
  return { name: 'shared', session, path: cut === -1 ? '' : t.path.slice(0, cut), file: t.path };
};

export const useSharedLinks = (
  store: Store,
  session: () => string,
  go: (to: Route) => void,
): void => {
  useWhenConnected(
    () => store.state.status,
    () => {
      void store.refreshSharedRoot();
    },
  );
  sharedLinks.provide(
    computed((): SharedLinks | null => {
      const root = store.state.sharedRoot;
      if (root === null) return null;
      return {
        place: { root, home: store.state.home },
        href: (t) => route.path(sharedRoute(session(), t)),
        open: (t) => {
          go(sharedRoute(session(), t));
        },
      };
    }),
  );
};

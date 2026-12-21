import { computed } from 'vue';

import { sessionLinks } from '../components/session-links.ts';
import type { Route } from '../router/create-router.ts';
import { route } from '../router/route.ts';
import type { Store } from '../store/create-store.ts';

// The session's screens provide the links a timeline row uses to name and open another session
// (session-links.ts): its title from this device's session list, its chat route.

export const useSessionLinks = (store: Store, go: (to: Route) => void): void => {
  sessionLinks.provide(
    computed(() => ({
      title: (session: string) => store.state.sessions.find((s) => s.session === session)?.title,
      href: (session: string) => route.path({ name: 'session', session }),
      open: (session: string) => {
        go({ name: 'session', session });
      },
    })),
  );
};

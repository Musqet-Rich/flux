import type { Router } from '../router/create-router.ts';
import type { Store } from '../store/create-store.ts';
import { useDaemonLanding } from './useDaemonLanding.ts';
import { usePresence } from './usePresence.ts';

// What follows the session on show: a switch to another daemon lands on a session there once it
// answers, and the box hears which session is in front of the operator (ADR 0049). A box that
// predates `presence.set` answers `not_found`, which is ignored.

export const useShownSession = (store: Store, router: Router): void => {
  useDaemonLanding(store.state, router);
  usePresence({
    status: () => store.state.status,
    session: () => {
      const shown = router.current.route;
      return 'session' in shown ? shown.session : null;
    },
    send: (session) => {
      void store.call('presence.set', { session }).catch(() => null);
    },
  });
};

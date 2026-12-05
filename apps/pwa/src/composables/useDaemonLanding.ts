import { watch } from 'vue';

import type { Router } from '../router/create-router.ts';
import { buildSessionTree } from '../tree/build-session-tree.ts';
import type { TreeSession } from '../tree/tree-types.ts';

// Another daemon opened (the picker, pairing another, an Unpair, a revocation, ADR 0037): the
// screen on show was the last one's, so it goes to the sessions screen at once, and once the new
// daemon's hello has answered (`daemon` set) it lands on a session there, saving the operator a
// tap: the session that was open on that daemon when it was last let go this visit, if it is
// still live, else the tree's first row (Home, the field marshal, when there is one). Only from
// the sessions screen: a notification that switched daemons to open a session (App.vue) routes
// there after the switch, which clears the landing, as does any move off the sessions screen the
// operator makes before the hello. Only within `answerWithin` of the switch, so a daemon that
// was out of reach does not pull the operator off the list when it comes back minutes later.
// Replaced, not pushed, so Back does not return to the empty list. The move to the sessions
// screen is synchronous, so the notification's route comes after it, not before; a switch passes
// through none open, so the daemon last shown is what it is compared with. Boot is
// useLaunchHome's.

const answerWithin = 10_000;

export type LandingState = Readonly<{
  activeDaemon: string | null;
  daemon: string | null;
  sessions: readonly TreeSession[];
}>;

const noView = { folded: new Set<string>(), seen: (): undefined => undefined };

const first = (sessions: readonly TreeSession[]): string | null => {
  const tree = buildSessionTree(sessions, noView);
  return (tree.rows[0] ?? tree.unassigned[0])?.session.session ?? null;
};

export const useDaemonLanding = (state: LandingState, router: Router): void => {
  // The session open on each daemon when it was let go, this visit.
  const last = new Map<string, string>();
  let shown = state.activeDaemon;
  // The daemon a switch opened, waiting for its hello to land on a session, and since when.
  let pending: { daemon: string; at: number } | null = null;

  watch(
    () => router.current.route.name,
    (name) => {
      if (name !== 'sessions') pending = null;
    },
    { flush: 'sync' },
  );

  watch(
    () => state.activeDaemon,
    (daemon) => {
      // Let go (or replaced at once): the route still shows what was open on it.
      const route = router.current.route;
      if (shown !== null && daemon !== shown && 'session' in route) last.set(shown, route.session);
      if (daemon === null || daemon === shown) return;
      if (shown !== null) {
        router.go({ name: 'sessions' });
        pending = { daemon, at: Date.now() };
      }
      shown = daemon;
    },
    { flush: 'sync' },
  );

  watch(
    () => [state.activeDaemon, state.daemon, state.sessions] as const,
    ([daemon, name, sessions]) => {
      if (pending === null || daemon !== pending.daemon || name === null) return;
      const late = Date.now() - pending.at > answerWithin;
      pending = null;
      if (late || router.current.route.name !== 'sessions') return;
      const live = sessions.filter((s) => s.archived !== true);
      const kept = last.get(daemon);
      const target = live.some((s) => s.session === kept) ? kept : first(live);
      if (target !== undefined && target !== null)
        router.replace({ name: 'session', session: target });
    },
  );
};

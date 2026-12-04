import type { WatchHandle } from 'vue';
import { watch } from 'vue';

import type { Router } from '../router/create-router.ts';
import { buildSessionTree } from '../tree/build-session-tree.ts';
import type { TreeSession } from '../tree/tree-types.ts';

// Launch opens Home, the field marshal, if there is one (ADR 0042 § 17). Only a launch onto the
// sessions screen, and only on the first hello's session list, empty or not (`sessions` gives null
// until a hello has answered): a launch onto a session (a notification opens the one it is about)
// or any move before the hello is the operator's choice, and a marshal made later, or met on a
// reconnect or another daemon, never pulls them off the screen they are on. Replaced, not pushed,
// so Back does not return to the empty list.

const noView = { folded: new Set<string>(), seen: (): undefined => undefined };

export const useLaunchHome = (
  sessions: () => readonly TreeSession[] | null,
  router: Router,
): void => {
  let done = false;
  let stop: WatchHandle | null = null;
  stop = watch(
    () => ({ screen: router.current.route.name, list: sessions() }),
    ({ screen, list }) => {
      if (done || (screen === 'sessions' && list === null)) return;
      done = true;
      stop?.();
      const home = list === null ? null : buildSessionTree(list, noView).home;
      if (screen === 'sessions' && home !== null)
        router.replace({ name: 'session', session: home });
    },
    { immediate: true },
  );
  if (done) stop();
};

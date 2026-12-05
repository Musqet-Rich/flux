import { watch } from 'vue';

import type { ConnectionStatus } from '../client/create-connection.ts';

// Runs a view's fetch from the box once the link is up: at once if it already is, else when it
// comes up, and again after each reconnect while the view is open. A view opened straight from a
// reload is set up before the pairing's connection exists, so a fetch from `onMounted` failed
// offline and nothing asked again, leaving Settings on "Loading…" until it was reopened.
export const useWhenConnected = (status: () => ConnectionStatus, run: () => void): void => {
  watch(
    status,
    (now, before) => {
      if (now === 'connected' && before !== 'connected') run();
    },
    { immediate: true },
  );
};

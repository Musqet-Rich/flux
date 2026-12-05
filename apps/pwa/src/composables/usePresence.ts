import { computed, onScopeDispose, ref, watch } from 'vue';

import type { ConnectionStatus } from '../client/create-connection.ts';

// Tells the box which session this page shows the operator (`presence.set`, ADR 0049), so it
// sends no reply-as-status push for a session already in front of them. Null while the page is
// hidden or shows no session. Sent on every change and each time the link comes up, and every 30
// seconds while a session is shown, since the box lets a report lapse after 90 (the relay never
// tells it a tab is gone). Suppression stays on the box: a service worker that drops a push it
// was sent would cost the device its subscription on iOS.

export interface PresenceOptions {
  status: () => ConnectionStatus;
  // The session the page shows, or null.
  session: () => string | null;
  send: (session: string | null) => void;
}

const refreshMs = 30_000;

export const usePresence = (o: PresenceOptions): void => {
  const visible = ref(document.visibilityState === 'visible');
  const onVisibility = (): void => {
    visible.value = document.visibilityState === 'visible';
  };
  const onHide = (): void => {
    visible.value = false;
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onHide);
  const shown = computed(() => (visible.value ? o.session() : null));
  const tell = (): void => {
    if (o.status() === 'connected') o.send(shown.value);
  };
  watch([shown, o.status], tell, { immediate: true });
  const timer = setInterval(() => {
    if (shown.value !== null) tell();
  }, refreshMs);
  onScopeDispose(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onHide);
  });
};

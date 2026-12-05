import type { Ref } from 'vue';
import { computed, onScopeDispose, ref, watch } from 'vue';

import type { ConnectionStatus } from '../client/create-connection.ts';

// Tells the box which session this page shows the operator (`presence.set`, ADR 0049), so it
// sends no reply-as-status push for a session already in front of them. Only while the operator
// is plainly there: the page visible, its window focused, and a pointer, key or touch in the last
// two minutes; else null, so a window left open on a laptop does not hold back the phone's pushes.
// Sent on every change and each time the link comes up, and every 30 seconds while a session is
// shown, since the box lets a report lapse after 90 (the relay never tells it a tab is gone); the
// tick also lets idle attention lapse here. Opening the page, or bringing it back to view, counts as input. Suppression stays on
// the box: a service worker that drops a push it was sent would cost the device its subscription
// on iOS.

export interface PresenceOptions {
  status: () => ConnectionStatus;
  // The session the page shows, or null.
  session: () => string | null;
  send: (session: string | null) => void;
}

const refreshMs = 30_000;
const idleMs = 120_000;
const inputs = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'] as const;
const focusEvents = ['focus', 'blur'] as const;

// Whether the operator is at this page now; `check` re-reads it (the tick calls it so an idle
// spell lapses).
const attention = (): { here: Ref<boolean>; check: () => void } => {
  let lastInput = Date.now();
  const read = (): boolean =>
    document.visibilityState === 'visible' &&
    document.hasFocus() &&
    Date.now() - lastInput < idleMs;
  const here = ref(read());
  const check = (): void => {
    here.value = read();
  };
  const onInput = (): void => {
    lastInput = Date.now();
    check();
  };
  // Bringing the page back to view is input: the operator came to watch.
  const onShown = (): void => {
    if (document.visibilityState === 'visible') onInput();
    else check();
  };
  // A page being put away may still read as visible and focused.
  const onHide = (): void => {
    here.value = false;
  };
  const options = { capture: true, passive: true };
  document.addEventListener('visibilitychange', onShown);
  window.addEventListener('pageshow', onShown);
  window.addEventListener('pagehide', onHide);
  for (const name of focusEvents) window.addEventListener(name, check);
  for (const name of inputs) window.addEventListener(name, onInput, options);
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', onShown);
    window.removeEventListener('pageshow', onShown);
    window.removeEventListener('pagehide', onHide);
    for (const name of focusEvents) window.removeEventListener(name, check);
    for (const name of inputs) window.removeEventListener(name, onInput, options);
  });
  return { here, check };
};

export const usePresence = (o: PresenceOptions): void => {
  const { here, check } = attention();
  const shown = computed(() => (here.value ? o.session() : null));
  const tell = (): void => {
    if (o.status() === 'connected') o.send(shown.value);
  };
  watch([shown, o.status], tell, { immediate: true });
  const timer = setInterval(() => {
    const before = shown.value;
    check();
    // A lapse is sent by the watch; a session still shown is told again to keep its lease.
    if (before !== null && shown.value === before) tell();
  }, refreshMs);
  onScopeDispose(() => {
    clearInterval(timer);
  });
};

import type { Ref } from 'vue';
import { onScopeDispose, watch } from 'vue';

// Back closes the phone's drawer (ADR 0042 § 17): opening it pushes a history entry at the same
// address, so the browser's Back, or the phone's back gesture, pops that entry and shuts the
// drawer rather than leaving the screen. Shut any other way (Escape, the backdrop, a choice, the
// screen turning wide), it pops its own entry, and `after` (the host told of the choice) runs
// only once the pop has landed, so a navigation the host makes is never undone by it. A second
// close while that pop is on its way pops nothing more: it only replaces `after`, if it has one.
// A shut the drawer did not make (`drop`: a move elsewhere, which pushed its own entry on top)
// leaves the entry where it is, a repeat of the address under the move, rather than popping the
// move away; with a pop already on its way, the `after` waiting on it still runs when it lands,
// never before, so a choice is never lost and its navigation is never the entry popped. A close
// that finds its entry no longer on top (a move pushed over it in the same flush) pops nothing
// and lets go of it, as a drop does.

export interface BackCloses {
  close: (after?: () => void) => void;
  drop: () => void;
}

// The drawer's own entry is the one shown: nothing was pushed over it since.
const onTop = (): boolean => {
  const state: unknown = history.state;
  return typeof state === 'object' && state !== null && Reflect.get(state, 'drawer') === true;
};

export const useBackCloses = (open: Ref<boolean>): BackCloses => {
  let owned = false;
  let closing = false;
  let pending: (() => void) | null = null;
  const settle = (): void => {
    owned = false;
    closing = false;
    open.value = false;
    const next = pending;
    pending = null;
    next?.();
  };
  const popped = (): void => {
    if (owned) settle();
  };
  addEventListener('popstate', popped);
  onScopeDispose(() => {
    removeEventListener('popstate', popped);
  });
  watch(open, (now) => {
    if (!now || owned) return;
    history.pushState({ drawer: true }, '');
    owned = true;
  });
  return {
    close: (after) => {
      open.value = false;
      if (!owned) {
        after?.();
        return;
      }
      pending = after ?? pending;
      if (closing) return;
      if (!onTop()) {
        settle();
        return;
      }
      closing = true;
      history.back();
    },
    drop: () => {
      open.value = false;
      if (closing) return;
      owned = false;
      pending = null;
    },
  };
};

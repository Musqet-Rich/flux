import type { Ref } from 'vue';
import { onScopeDispose, watch } from 'vue';

// Back closes the phone's drawer (ADR 0042 § 17): opening it pushes a history entry at the same
// address, so the browser's Back, or the phone's back gesture, pops that entry and shuts the
// drawer rather than leaving the screen. Shut any other way (Escape, the backdrop, a choice), it
// pops its own entry, and `after` (the host told of the choice) runs only once the pop has
// landed, so a navigation the host makes is never undone by it. A shut the drawer did not make
// (`drop`: a move elsewhere, which pushed its own entry on top) leaves the entry where it is, a
// harmless repeat of the address under the move, rather than popping the move away.

export interface BackCloses {
  close: (after?: () => void) => void;
  drop: () => void;
}

export const useBackCloses = (open: Ref<boolean>): BackCloses => {
  let owned = false;
  let pending: (() => void) | null = null;
  const popped = (): void => {
    if (!owned) return;
    owned = false;
    open.value = false;
    const next = pending;
    pending = null;
    next?.();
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
      pending = after ?? null;
      history.back();
    },
    drop: () => {
      owned = false;
      open.value = false;
    },
  };
};

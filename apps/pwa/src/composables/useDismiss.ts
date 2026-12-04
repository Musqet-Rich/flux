import type { Ref } from 'vue';
import { onScopeDispose, watch } from 'vue';

import { useEscape } from './useEscape.ts';

// Closes a popup (a `role="menu"` list, the image overlay) the way the platform's own do:
// Escape (useEscape, live while `open`, so the newest popup is the one it closes and the key is
// consumed), or a tap anywhere outside `root`. The tap listener exists only while `open` is
// true, on the document so a tap on another bubble's trigger closes this menu before opening
// that one; `pointerdown` rather than `click` so a tap that starts a scroll still dismisses.
// Given the menu's `trigger`, an Escape gives the focus back to it, as a menu button does, so a
// keyboard user is not left on nothing: when the focus was within `root` (on an item the list
// takes with it, or the trigger itself) or nowhere, never when it was taken elsewhere. A tap
// outside leaves the focus where the tap put it.

export const useDismiss = (
  open: Ref<boolean>,
  root: Ref<HTMLElement | null>,
  trigger?: Ref<HTMLElement | null>,
): void => {
  const close = (): void => {
    open.value = false;
  };
  const escape = (): void => {
    const at = document.activeElement;
    const ours = at === null || at === document.body || (root.value?.contains(at) ?? false);
    close();
    if (ours) trigger?.value?.focus();
  };
  const onPointer = (event: PointerEvent): void => {
    const inside = event.target instanceof Node && (root.value?.contains(event.target) ?? false);
    if (!inside) close();
  };
  const detach = (): void => {
    document.removeEventListener('pointerdown', onPointer);
  };
  useEscape(escape, open);
  watch(open, (on) => {
    if (on) document.addEventListener('pointerdown', onPointer);
    else detach();
  });
  onScopeDispose(detach);
};

import type { Ref } from 'vue';
import { nextTick, onScopeDispose, watch } from 'vue';

const focusable = 'button:not([disabled]), select, input, textarea, [href]';

// Whether an element is on the page and drawn: `checkVisibility` would say so, but iOS Safari
// before 17.4 lacks it.
const shown = (el: HTMLElement): boolean => el.isConnected && el.getClientRects().length > 0;

// The focus of a modal panel that is hidden rather than unmounted (the tree drawer): while `open`,
// the focus moves in, to the item marked `aria-current` or else the panel; Tab and Shift+Tab wrap
// inside it; a focus that fell out (its element removed, a daemon picked) comes back in on the
// next Tab; and a dialog opened over the panel (the daemon picker's "Pair another daemon") keeps
// its own Tab. On close, once the page has redrawn, the focus returns to `opener`, whatever
// opened it, if it is still shown, or else to `fallback`, if that is: a panel that shut because
// the layout changed may have taken its opener out of sight (the tree drawer's button, hidden on
// a wide screen, whose sidebar holds the tree instead). The keys are heard on the document, so a
// focus left on nothing is still caught.
export const useModalFocus = (
  open: Ref<boolean>,
  panel: Ref<HTMLElement | null>,
  opener: () => HTMLElement | null,
  fallback: () => HTMLElement | null = () => null,
): void => {
  const onKey = (event: KeyboardEvent): void => {
    const root = panel.value;
    if (event.key !== 'Tab' || root === null) return;
    const at = document.activeElement;
    const modal = at?.closest('[aria-modal="true"]') ?? null;
    if (modal !== null && modal !== root) return;
    const items = [...root.querySelectorAll<HTMLElement>(focusable)];
    const first = items[0] ?? root;
    const last = items.at(-1) ?? root;
    const back = at === first || at === root ? last : null;
    const wrap = event.shiftKey ? back : at === last ? first : null;
    const to = modal === null ? first : wrap;
    if (to === null) return;
    event.preventDefault();
    to.focus();
  };
  watch(open, async (on) => {
    if (!on) {
      document.removeEventListener('keydown', onKey);
      await nextTick();
      const back = [opener(), fallback()].find((el) => el !== null && shown(el));
      back?.focus();
      return;
    }
    document.addEventListener('keydown', onKey);
    // After the panel is drawn, so the focus lands on something shown.
    await nextTick();
    const current = panel.value?.querySelector<HTMLElement>('[aria-current="page"]');
    (current ?? panel.value)?.focus();
  });
  onScopeDispose(() => {
    document.removeEventListener('keydown', onKey);
  });
};

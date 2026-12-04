import { onScopeDispose } from 'vue';

import { escapeStack } from '../components/escape-stack.ts';
import { switchChord } from '../components/switch-chord.ts';
import type { SwitchKey } from '../store/store-state.ts';

// The keyboard's way between sessions (switch-chord.ts): the device's chord steps along
// `order`, the session tree's rows top to bottom (ADR 0042 § 17), wrapping, and from a screen
// with no row of its own (the list, New, Settings, an archived session) → lands on the first
// row and ← on the last. Not while something is open on top (escape-stack.ts), which would be
// left standing over a screen it does not belong to. The key is taken only when a switch would
// happen, so with one session ⌘← is still the browser's Back; a held key's repeats are taken
// too, or the browser would walk Back after the first step, but they switch nothing: each
// switch pushes a history entry and syncs a log. Heard on the window for the caller's life; a
// hidden tree passes `off`.
export const useSwitchChord = (
  chord: () => SwitchKey,
  order: () => readonly string[],
  active: () => string | null,
  select: (session: string) => void,
): void => {
  const onKey = (event: KeyboardEvent): void => {
    const step = switchChord.step(chord(), event, switchChord.apple);
    if (step === 0 || escapeStack.open()) return;
    const list = order();
    const open = active();
    const at = open === null ? -1 : list.indexOf(open);
    const to = at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length;
    const target = list[to];
    if (target === undefined || target === open) return;
    event.preventDefault();
    if (!event.repeat) select(target);
  };
  window.addEventListener('keydown', onKey);
  onScopeDispose(() => {
    window.removeEventListener('keydown', onKey);
  });
};

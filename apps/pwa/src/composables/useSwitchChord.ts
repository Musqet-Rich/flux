import { onScopeDispose } from 'vue';

import { escapeStack } from '../components/escape-stack.ts';
import { switchChord } from '../components/switch-chord.ts';
import type { SwitchKey } from '../store/store-state.ts';
import type { SessionTree, TreeSession } from '../tree/tree-types.ts';

// The keyboard's way between sessions (switch-chord.ts): the device's chord steps along the
// session tree's rows top to bottom (ADR 0042 § 17), wrapping, and from a screen with no row
// of its own (the list, New, Settings, an archived session) → lands on the first row and ← on
// the last. An open session hidden in a folded branch steps from the nearest row shown above
// it, its folded general. Not while something is open on top (escape-stack.ts), which would be
// left standing over a screen it does not belong to. The key is taken only when a switch would
// happen, so with one session ⌘← is still the browser's Back; a held key's repeats are taken
// too, or the browser would walk Back after the first step, but they switch nothing: each
// switch pushes a history entry and syncs a log. Heard on the window for the caller's life; a
// hidden tree passes `off`.

// Where `session` sits in `order`: its own row, or its nearest ancestor's that is shown; -1
// when none is, or when it is archived or gone, which has no place in the tree whatever its
// parent's. Bounded by the list's length, so a parent loop cannot spin.
const placeOf = (
  order: readonly string[],
  sessions: readonly TreeSession[],
  session: string | null,
): number => {
  const live = sessions.filter((s) => s.archived !== true);
  const parents = new Map(live.map((s) => [s.session, s.parent] as const));
  if (session === null || !parents.has(session)) return -1;
  let at: string | undefined = session;
  for (let hops = 0; at !== undefined && hops <= live.length; hops += 1) {
    const index = order.indexOf(at);
    if (index >= 0) return index;
    at = parents.get(at);
  }
  return -1;
};

export const useSwitchChord = (
  chord: () => SwitchKey,
  tree: () => SessionTree,
  sessions: () => readonly TreeSession[],
  active: () => string | null,
  select: (session: string) => void,
): void => {
  const onKey = (event: KeyboardEvent): void => {
    const step = switchChord.step(chord(), event, switchChord.apple);
    if (step === 0 || escapeStack.open()) return;
    const { rows, unassigned } = tree();
    const list = [...rows, ...unassigned].map((row) => row.session.session);
    const open = active();
    const at = placeOf(list, sessions(), open);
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

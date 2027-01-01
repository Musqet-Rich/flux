const kinds = ['[data-code]', '.cb > div button', '.does button'];
const pieces = kinds.join(', ');
const stop = kinds.map((kind) => `${kind}[tabindex="0"]`).join(', ');

// A message in the history, or the one that is being written.
const groupOf = (one: Element): Element | null => one.closest('.item') ?? one.closest('.msgs .ag');
const allIn = (group: Element | null): HTMLElement[] => [
  ...(group?.querySelectorAll<HTMLElement>(pieces) ?? []),
];

// Whatever can be pressed to copy something of a message, and whatever else is in the row below it, is one
// stop for Tab, and the arrows go from one to the next. A message may have dozens of them, and a chat has
// hundreds of messages. It is the first one, or the one that had the focus last.

// Those that go. Several may go at once, and are all on the page until the last one is done.
const going = new WeakSet<Element>();

const handOn = (group: Element | null, gone: Element): void => {
  const all = allIn(group);
  for (const one of all) if (gone.contains(one)) going.add(one);
  const left = all.filter((one) => !going.has(one));
  if (left.some((one) => one.matches(stop))) return;
  const [next] = left;
  if (next !== undefined) next.tabIndex = 0;
};

// For a piece of code, which begins as no stop. Gives back what to do once it is gone.
const join = (one: HTMLElement): (() => void) => {
  const group = groupOf(one);
  going.delete(one);
  if (!group?.querySelector(stop)) one.tabIndex = 0;
  return () => {
    one.tabIndex = -1;
    handOn(group, one);
  };
};

const focused = (one: HTMLElement): void => {
  for (const other of groupOf(one)?.querySelectorAll<HTMLElement>(stop) ?? []) other.tabIndex = -1;
  one.tabIndex = 0;
};

// To the one before or after. Says whether the key was for that.
const moved = (
  one: HTMLElement,
  {
    key,
    altKey,
    ctrlKey,
    metaKey,
    shiftKey,
  }: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): boolean => {
  if (altKey || ctrlKey || metaKey || shiftKey) return false;
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
  const all = allIn(groupOf(one));
  all[all.indexOf(one) + (key === 'ArrowLeft' ? -1 : 1)]?.focus();
  return true;
};

const buttonOf = ({ target }: Event): HTMLElement | null =>
  target instanceof Element ? target.closest('button') : null;

const came = (event: Event): void => {
  const button = buttonOf(event);
  if (button !== null) focused(button);
};
const typed = (event: KeyboardEvent): void => {
  const button = buttonOf(event);
  if (button !== null && moved(button, event)) event.preventDefault();
};

// For what holds buttons, whichever they are and whenever they come. Used as a `ref`.
const row = (holder: HTMLElement | null): (() => void) | undefined => {
  const group = holder === null ? null : groupOf(holder);
  if (holder === null || group === null) return undefined;
  const settle = (): void => {
    const all = allIn(group);
    for (const one of all) if (holder.contains(one)) going.delete(one);
    // A button that is new has no `tabindex` yet, and is a stop without one.
    const kept = all.find((one) => one.matches(stop)) ?? all[0];
    for (const one of all) one.tabIndex = one === kept ? 0 : -1;
  };
  settle();
  const changed = new MutationObserver(settle);
  changed.observe(holder, { childList: true, subtree: true });
  holder.addEventListener('focusin', came);
  holder.addEventListener('keydown', typed);
  return () => {
    changed.disconnect();
    holder.removeEventListener('focusin', came);
    holder.removeEventListener('keydown', typed);
    handOn(group, holder);
  };
};

export const copyStops: {
  join: typeof join;
  focused: typeof focused;
  moved: typeof moved;
  row: typeof row;
} = { join, focused, moved, row };

const pieces = '[data-code]';
const stop = `${pieces}[tabindex="0"]`;

const groupOf = (one: Element): Element | null => one.closest('.ag');

// The pieces of code in one message can be pressed, and a message may have dozens. So they are one stop for
// Tab, and the arrows go from one to the next. It is the first one, or the one that had the focus last.

// Gives back what to do once it is gone.
const join = (one: HTMLElement): (() => void) => {
  const group = groupOf(one);
  if (!group?.querySelector(stop)) one.tabIndex = 0;
  return () => {
    if (one.tabIndex !== 0) return;
    one.tabIndex = -1;
    const next = [...(group?.querySelectorAll<HTMLElement>(pieces) ?? [])].find(
      (other) => other !== one,
    );
    if (next !== undefined) next.tabIndex = 0;
  };
};

const focused = (one: HTMLElement): void => {
  for (const other of groupOf(one)?.querySelectorAll<HTMLElement>(stop) ?? []) other.tabIndex = -1;
  one.tabIndex = 0;
};

// To the one before or after. Says whether the key was for that.
const moved = (one: HTMLElement, key: string): boolean => {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
  const all = [...(groupOf(one)?.querySelectorAll<HTMLElement>(pieces) ?? [])];
  all[all.indexOf(one) + (key === 'ArrowLeft' ? -1 : 1)]?.focus();
  return true;
};

export const codeStops: {
  join: typeof join;
  focused: typeof focused;
  moved: typeof moved;
} = { join, focused, moved };

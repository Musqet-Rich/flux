// The arrow keys of a `role="menu"` list, as the ARIA menu pattern has them: ↓ and ↑ move the
// focus to the next and previous item, wrapping, Home and End to the first and last. Escape is
// useDismiss's. `first` puts the focus on the list's first item, for a menu that opened from the
// keyboard or changed what it lists. Any other key is left alone.

const items = (menu: HTMLElement): HTMLElement[] => [
  ...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'),
];

const step = (key: string, at: number, count: number): number | null => {
  if (key === 'ArrowDown') return (at + 1) % count;
  if (key === 'ArrowUp') return at <= 0 ? count - 1 : at - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
};

const onKey = (event: KeyboardEvent): void => {
  const menu = event.currentTarget;
  if (!(menu instanceof HTMLElement)) return;
  const list = items(menu);
  const at = list.findIndex((item) => item === document.activeElement);
  const next = list.length === 0 ? null : step(event.key, at, list.length);
  if (next === null) return;
  event.preventDefault();
  list[next]?.focus();
};

const first = (menu: HTMLElement | null): void => {
  if (menu !== null) items(menu)[0]?.focus();
};

export const menuKeys = { onKey, first };

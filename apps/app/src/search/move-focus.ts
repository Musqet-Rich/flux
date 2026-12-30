const steps = new Map([
  ['ArrowDown', 1],
  ['ArrowUp', -1],
]);

// The arrow keys go from the field through what was found, and round. A letter typed there goes on in
// the field. Says whether the key was used up.
export const moveFocus = (
  { key, ctrlKey, metaKey, altKey }: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
  field: HTMLElement,
  rows: readonly HTMLElement[],
): boolean => {
  const by = steps.get(key);
  const isLetter = key.length === 1 && key !== ' ' && !ctrlKey && !metaKey && !altKey;
  if (by === undefined) {
    if (isLetter || key === 'Backspace') field.focus();
    return false;
  }
  const all = [field, ...rows];
  const at = all.findIndex((one) => one === document.activeElement);
  all[(at + by + all.length) % all.length]?.focus();
  return true;
};

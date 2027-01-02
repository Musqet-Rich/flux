// For a button that goes once it has done its work, used as a `ref`. If the keyboard is at it then, it is
// next at what unfolded the place where it stood, and not at the top of the page.
export const handFocusBack = (button: HTMLElement | null): (() => void) | undefined => {
  if (button === null) return undefined;
  const unfolds = button.closest('.act')?.querySelector<HTMLElement>('[aria-expanded]');
  return () => {
    if (document.activeElement === button) unfolds?.focus({ preventScroll: true });
  };
};

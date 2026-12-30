import type { RefObject } from 'react';
import { useEffect } from 'react';

// Gives the focus to the row of this `data-path`, or to the first, if what had it is gone. That is
// looked at once, whenever `isReady` begins.
export const useRowFocus = (
  list: RefObject<HTMLElement | null>,
  { path, isReady, orFirst }: { path: string | undefined; isReady: boolean; orFirst: boolean },
): void => {
  useEffect(() => {
    if (!isReady || document.activeElement !== document.body) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-path]') ?? [])];
    const row = rows.find(({ dataset }) => dataset['path'] === path);
    (row ?? (orFirst ? rows[0] : undefined))?.focus();
  }, [list, path, isReady, orFirst]);
};

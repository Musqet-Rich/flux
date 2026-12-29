import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

// The settings open with the focus on their title, which this gives. On a phone what had it goes
// with the screen it was on: then it is on the title of the page, or back on the row of the menu
// that the page was opened from. `shown`: the page that is, if any.
export const useSettingsFocus = (
  settings: RefObject<HTMLElement | null>,
  shown: string | undefined,
  isPhone: boolean,
): RefObject<HTMLHeadingElement | null> => {
  const title = useRef<HTMLHeadingElement>(null);
  const isOpen = useRef(false);
  const last = useRef(shown);
  useLayoutEffect(() => {
    const row = settings.current?.querySelector<HTMLElement>(`[data-page="${last.current ?? ''}"]`);
    if (isOpen.current && shown === undefined && row) row.focus();
    else if (isPhone || !isOpen.current) title.current?.focus();
    isOpen.current = true;
    last.current = shown;
  }, [settings, isPhone, shown]);
  return title;
};

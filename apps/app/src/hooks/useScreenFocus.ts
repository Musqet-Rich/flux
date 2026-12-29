import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

// On a phone one of two screens is shown, and the other cannot hold the focus. Takes it along when
// they change: to the title of the chat, or to the row it was opened from,
// or the button for a new one.
export const useScreenFocus = (
  page: RefObject<HTMLElement | null>,
  { isPhone, isChat }: { isPhone: boolean; isChat: boolean },
): void => {
  const was = useRef(isChat);
  useEffect(() => {
    if (was.current === isChat) return;
    was.current = isChat;
    if (!isPhone) return;
    const find = (target: string): HTMLElement | null | undefined =>
      page.current?.querySelector<HTMLElement>(target);
    const target = isChat
      ? find('[data-focus="chat"]')
      : (find('[aria-current="true"]') ?? find('[data-focus="new"]'));
    target?.focus({ preventScroll: true });
  }, [page, isPhone, isChat]);
};

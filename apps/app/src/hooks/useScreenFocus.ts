import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

// On a phone one of two screens is shown, and the other cannot hold the focus. Takes it along when
// they change: to the title of the chat, or to the row it was opened from.
export const useScreenFocus = (
  page: RefObject<HTMLElement | null>,
  { isPhone, isChat }: { isPhone: boolean; isChat: boolean },
): void => {
  const was = useRef(isChat);
  useEffect(() => {
    if (was.current === isChat) return;
    was.current = isChat;
    if (!isPhone) return;
    const target = isChat ? '[data-focus="chat"]' : '[aria-current="true"]';
    page.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }, [page, isPhone, isChat]);
};

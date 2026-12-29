import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

// On a phone one of two screens is shown, and the other cannot hold the focus. Takes it along when
// they change: to the title of the chat, or to the row it was opened from,
// or the button for a new one.
export const useScreenFocus = (
  page: RefObject<HTMLElement | null>,
  { isPhone, isChat, session }: { isPhone: boolean; isChat: boolean; session: string | undefined },
): void => {
  const was = useRef(isChat);
  const before = useRef(session);
  // A session that has just begun takes the place of the screen it was begun on, and of its focus.
  useEffect(() => {
    const isFromNew = before.current === undefined && session !== undefined;
    before.current = session;
    if (!isFromNew || document.activeElement !== document.body) return;
    page.current?.querySelector<HTMLElement>('[data-focus="chat"]')?.focus({ preventScroll: true });
  }, [page, session]);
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

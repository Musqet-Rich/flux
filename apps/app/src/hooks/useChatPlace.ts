import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';

import type { SessionView } from '../connection/live-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useStayPut } from './useStayPut.ts';
import { useWatched } from './useWatched.ts';

export interface ChatPlace {
  // What scrolls, all that is in it, and the field to write in.
  box: RefObject<HTMLDivElement | null>;
  column: RefObject<HTMLDivElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
  toEnd: () => void;
  // Gives the focus to the field.
  toBox: () => void;
  // Gives the focus to what is there when a button has gone.
  leftOver: () => void;
}

// Where the operator is in a chat: what is read stays in its place, and the focus is never lost.
export const useChatPlace = (
  { chat: { loadOlder }, isTouch: touch }: Pick<AppParts, 'chat' | 'isTouch'>,
  { olderPage }: Pick<SessionView, 'olderPage'>,
): ChatPlace => {
  const isTouch = useWatched(touch);
  const box = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const hasFailed = olderPage === 'failed';
  const nearStart = useCallback(() => {
    // After a failure it is for the operator to try again, or each move would ask once more.
    if (!hasFailed) loadOlder();
  }, [loadOlder, hasFailed]);
  useStayPut(box, column, nearStart);
  const toBox = (): void => {
    field.current?.focus();
  };
  return {
    box,
    column,
    field,
    toEnd: () => box.current?.scrollTo({ top: 0 }),
    toBox,
    leftOver: () => {
      // With a finger the field would bring up the keyboard.
      if (isTouch) box.current?.focus();
      else toBox();
    },
  };
};

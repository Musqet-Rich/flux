import type { Reply } from '@flux/protocol';
import { useState } from 'react';

import { bringBack } from '../chat/bring-back.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface BringBack {
  // Why it stays where it is, once that was tried and for as long as it is so.
  stays: string | undefined;
  // `bring` says whether it was put in the message box.
  attempt: (bring: () => boolean) => void;
}

// Brings a text that answered `reply` back to the message box, if it fits there.
export const useBringBack = (
  { drafts, attached }: Pick<AppParts, 'drafts' | 'attached'>,
  session: string,
  reply: Reply | undefined,
): BringBack => {
  useWatched(drafts.of(session));
  useWatched(drafts.replyOf(session));
  useWatched(attached.of(session));
  const [wasTried, setTried] = useState(false);
  const isHeld = wasTried && !bringBack.fits({ drafts, attached }, session, reply);
  // It is not said again by itself when the next message is written.
  if (wasTried && !isHeld) setTried(false);
  return {
    stays: isHeld ? 'Send or remove what you are writing first.' : undefined,
    attempt: (bring) => {
      setTried(!bring());
    },
  };
};

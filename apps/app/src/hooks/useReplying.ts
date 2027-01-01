import type { Reply } from '@flux/protocol';
import type { RefObject } from 'react';
import { useCallback } from 'react';

import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { useKnowsReply } from './useKnowsReply.ts';

// Chooses what the next message answers, and has the operator go on in `field`. Missing if the box of the
// session does not know of answers.
export const useReplying = (
  { actions, connection }: Pick<AppParts, 'actions' | 'connection'>,
  { row: { session, owner } }: FoundSession,
  field: RefObject<HTMLElement | null>,
): ((to: Reply) => void) | undefined => {
  const isKnown = useKnowsReply({ connection }, owner);
  const reply = useCallback(
    (to: Reply) => {
      actions.reply(session, to);
      field.current?.focus();
    },
    [actions, session, field],
  );
  return isKnown === true ? reply : undefined;
};

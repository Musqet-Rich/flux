import { useState } from 'react';

import type { AppParts } from '../page/app-parts.ts';

interface Sending {
  // Whether the field is to be emptied.
  send: (text: string, how: 'steer' | 'queue') => boolean;
  // One of the answers that the agent offers.
  answer: (text: string) => void;
  // The operator typed what clears the context at a terminal, and is asked about it first.
  isClearing: boolean;
  cleared: () => void;
}

// What is written in a chat goes to its agent. `mode`: what a normal send does.
export const useSending = (
  { actions, attached }: Pick<AppParts, 'actions' | 'attached'>,
  session: string,
  mode: 'steer' | 'queue',
  toEnd: () => void,
): Sending => {
  const [isClearing, setClearing] = useState(false);
  // The agent would take it as well, and Flux would not know that it did.
  const clears = (text: string): boolean =>
    text.trim() === '/clear' && attached.of(session).now().length === 0;
  return {
    send: (text, how) => {
      const isClear = clears(text);
      const isTaken = isClear || actions.send(session, text, how);
      if (isClear) setClearing(true);
      if (isTaken) toEnd();
      return isTaken;
    },
    answer: (text) => {
      actions.answer(session, text, mode);
      toEnd();
    },
    isClearing,
    cleared: () => {
      setClearing(false);
    },
  };
};

import type { ReactElement } from 'react';

import type { Goal } from '../chat/sought.ts';
import { useTyping } from '../hooks/useTyping.ts';

const words = {
  looking: 'Loading back to that message.',
  gone: 'That message is not in this chat any more.',
  stuck: 'Older messages could not be loaded, so that one is not here.',
} as const;

interface Props {
  goal: Goal | undefined;
  // Whether the chat shows it.
  isShown: boolean;
  typed: () => void;
  drop: () => void;
}

// Stays in sight at the end of a chat while a message is looked for that the search has found.
export const SoughtLine = ({ goal, isShown, typed, drop }: Props): ReactElement | null => {
  useTyping(goal?.state === 'looking', typed);
  if (goal === undefined || isShown) return null;
  const state = goal.state === 'here' ? 'gone' : goal.state;
  return (
    <div className="sought">
      <output className="small">{words[state]}</output>
      <button type="button" className="btn" onClick={drop}>
        {state === 'looking' ? 'Stop' : 'OK'}
      </button>
    </div>
  );
};

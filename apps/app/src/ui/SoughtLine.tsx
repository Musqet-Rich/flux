import type { ReactElement } from 'react';

import type { Goal } from '../chat/sought.ts';

const words = {
  looking: 'Loading back to that message.',
  gone: 'That message is not in this chat any more.',
  stuck: 'Older messages could not be loaded, so that one is not here.',
} as const;

interface Props {
  goal: Goal | undefined;
  // Whether the chat shows it.
  isShown: boolean;
  drop: () => void;
}

// Stays in sight at the end of a chat while a message is looked for that the search has found.
export const SoughtLine = ({ goal, isShown, drop }: Props): ReactElement | null => {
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

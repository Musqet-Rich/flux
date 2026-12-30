import type { ReactElement } from 'react';

import type { SendWays } from '../chat/send-ways.ts';

interface Props {
  id: string;
  ways: SendWays;
  // Send is held down.
  isLong: boolean;
  isStill: boolean;
  // Missing while the message is on its way.
  submitOther: (() => void) | undefined;
}

// Above the box: what Send does with the message, and the other way as a button of its own, for
// whoever does not know of the long press or cannot do it.
export const SendWay = (props: Props): ReactElement => {
  const { id, isLong, isStill, submitOther } = props;
  const { says, choice } = props.ways;
  return (
    <div className="way small muted">
      <span id={id} className="grow">
        {isLong && choice !== undefined ? choice.ifHeld : says}
      </span>
      {choice === undefined ? null : (
        <button
          type="button"
          className="btn"
          title="Ctrl or Cmd and Enter"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          aria-disabled={isStill}
          onClick={submitOther}
        >
          {choice.name}
        </button>
      )}
    </div>
  );
};

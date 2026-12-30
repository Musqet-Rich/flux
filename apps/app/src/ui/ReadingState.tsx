import type { ReactElement, ReactNode } from 'react';

import type { Connection } from '../connection/connection.ts';
import { changeText } from '../details/change-text.ts';
import type { Reading } from '../hooks/useReading.ts';
import { useWatched } from '../hooks/useWatched.ts';

interface Props {
  connection: Connection;
  reading: Pick<Reading<unknown>, 'said' | 'isLoading' | 'why' | 'again'>;
  // In place of the words for this code.
  gone?: string;
  // About what is shown, beside the button.
  children?: ReactNode;
}

// How it stands with something that is read from a box, and a way to read it again.
export const ReadingState = ({
  connection,
  reading: { said, isLoading, why, again },
  gone,
  children,
}: Props): ReactElement => {
  const isUp = useWatched(connection).state === 'ready';
  const reason = (): string => {
    if (!isUp && isLoading) return 'There is no connection. This is read once there is one.';
    if (why !== undefined && !isLoading) {
      const text = why.code === 'not_found' && gone !== undefined ? gone : changeText.why(why);
      return said === undefined ? text : `${text} What you see may be old.`;
    }
    return said === undefined ? 'Loading.' : '';
  };
  return (
    <div className="reading">
      <div className="grow small muted">
        {children}
        <output dir="auto">{reason()}</output>
      </div>
      <button
        type="button"
        className="btn"
        aria-disabled={isLoading}
        onClick={() => {
          if (!isLoading) again();
        }}
      >
        Look again
      </button>
    </div>
  );
};

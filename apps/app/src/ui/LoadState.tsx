import type { ReactElement } from 'react';

import { reasonOf } from '../chat/reason-of.ts';
import type { Reading } from '../hooks/useReading.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { handFocusBack } from '../page/hand-focus-back.ts';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  reading: Pick<Reading<unknown>, 'isLoading' | 'why' | 'again'>;
  // Said if its box does not have it.
  gone: string;
}

// How it stands with something that a press in the chat brings. Nothing to be seen once it is here. If it did
// not come, it can be tried again, unless there is nothing to come.
export const LoadState = ({
  parts: { connection },
  reading: { isLoading, why, again },
  gone,
}: Props): ReactElement => {
  const isUp = useWatched(connection).state === 'ready';
  const isHere = !isLoading && why === undefined;
  const text = (): string => {
    if (!isUp && isLoading) return 'There is no connection. This is loaded once there is one.';
    if (isLoading) return 'Loading';
    if (why === undefined) return 'Loaded';
    return why.code === 'not_found' ? gone : `This could not be loaded: ${reasonOf(why.code)}.`;
  };
  return (
    <div className="load">
      {/* That it is here can be seen, but has to be said to whoever only hears it. */}
      <output className={isHere ? 'unseen' : 'muted'}>{text()}</output>
      {why === undefined || why.code === 'not_found' ? null : (
        <button
          ref={handFocusBack}
          type="button"
          className="btn"
          aria-disabled={isLoading}
          onClick={() => {
            if (!isLoading) again();
          }}
        >
          Try again
        </button>
      )}
    </div>
  );
};

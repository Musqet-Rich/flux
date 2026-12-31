import type { ReactElement } from 'react';

import type { BoxUpdateView } from '../hooks/useBoxUpdate.ts';
import { updateText } from '../update/update-text.ts';

// What can be asked of a box about its version, as things stand.
export const UpdateButtons = ({ now, ask }: BoxUpdateView): ReactElement => {
  const isBusy = updateText.isUnderWay(now) || updateText.isAsked(now);
  const newer = updateText.offered(now);
  return (
    <div className="acts">
      {newer === undefined || isBusy ? null : (
        <button
          type="button"
          className="btn pri"
          onClick={() => {
            ask({});
          }}
        >
          Update to {newer}
          {now.update?.takenBack === true ? ' again' : ''}
        </button>
      )}
      {/* One that is away may be done with it long before it hears of this. */}
      {now.update?.state === 'waiting' && now.isAwake ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            ask({ now: true });
          }}
        >
          Update now, without waiting
        </button>
      ) : null}
      <button
        type="button"
        className="btn"
        aria-disabled={isBusy}
        onClick={() => {
          if (!isBusy) ask({ look: true });
        }}
      >
        Look for a newer version
      </button>
    </div>
  );
};

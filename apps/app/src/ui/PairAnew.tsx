import type { ReactElement, ReactNode } from 'react';

import { FirstScreen } from './FirstScreen.tsx';

// Asked first, or whoever gets the operator to open a link of theirs would have what is typed next.
export const PairAnew = ({
  start,
  goBack,
}: {
  start: () => void;
  goBack: ReactNode;
}): ReactElement => (
  <FirstScreen
    title="This browser is paired already"
    actions={
      <div className="acts">
        <button type="button" className="btn" onClick={start}>
          Pair it anew
        </button>
        {goBack}
      </div>
    }
  >
    <p>
      If you go on, it leaves the computer it is paired with for the one that made this link. Go on
      only if you made the link yourself.
    </p>
  </FirstScreen>
);

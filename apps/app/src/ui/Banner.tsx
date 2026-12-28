import type { ReactElement } from 'react';

import type { LineText } from '../page/line-text.ts';

interface Props {
  banner: LineText['banner'];
  tryNow: () => void;
}

// The place is always there, or a screen reader would not hear what comes into it.
export const Banner = ({ banner, tryNow }: Props): ReactElement => (
  <output>
    {banner === undefined ? null : (
      <div className="banner">
        <span className="grow">{banner.text}</span>
        {banner.canTry ? (
          <button type="button" className="btn" onClick={tryNow}>
            Try now
          </button>
        ) : null}
      </div>
    )}
  </output>
);

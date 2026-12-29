import type { ReactElement, ReactNode } from 'react';

import { Icon } from './Icon.tsx';

// Above the screen beside the list, with the way back on a phone.
export const ScreenBar = ({
  back,
  children,
}: {
  back: () => void;
  children: ReactNode;
}): ReactElement => (
  <header className="bar">
    <button type="button" className="ico phone-only" aria-label="Back" onClick={back}>
      <Icon name="back" />
    </button>
    <div className="grow">{children}</div>
  </header>
);

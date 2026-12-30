import type { ReactElement, RefObject } from 'react';

import { Icon } from './Icon.tsx';

interface Props {
  // It can hold the focus.
  title: RefObject<HTMLHeadingElement | null>;
  titleId: string;
  text: string;
  // To the menu, if that is not in sight.
  back: (() => void) | undefined;
  close: () => void;
  closeName?: string;
}

// Above a window such as the settings: where one is, and the ways out.
export const SettingsBar = ({
  title,
  titleId,
  text,
  back,
  close,
  closeName = 'Close settings',
}: Props): ReactElement => (
  <header className="bar">
    {back === undefined ? null : (
      <button type="button" className="ico" aria-label="Back" onClick={back}>
        <Icon name="back" />
      </button>
    )}
    <h2 id={titleId} ref={title} tabIndex={-1} className="ttl grow ell">
      {text}
    </h2>
    <button type="button" className="ico" aria-label={closeName} onClick={close}>
      <Icon name="cross" />
    </button>
  </header>
);

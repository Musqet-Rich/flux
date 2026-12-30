import type { ReactElement, RefObject } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Icon } from './Icon.tsx';

interface Props {
  parts: Pick<AppParts, 'isPhone' | 'panel'>;
  name: string;
  // It can hold the focus.
  title: RefObject<HTMLHeadingElement | null>;
  close: () => void;
}

// Above the details: whose they are, and the way back to the chat.
export const DetailsBar = ({ parts, name, title, close }: Props): ReactElement => {
  const { panel } = parts;
  const isPhone = useWatched(parts.isPhone);
  const { isBig } = useWatched(panel);
  return (
    <header className="bar">
      {isPhone ? (
        <button type="button" className="ico" aria-label="Back to the chat" onClick={close}>
          <Icon name="back" />
        </button>
      ) : null}
      <div className="grow">
        <div className="eye">Session</div>
        <h2 ref={title} tabIndex={-1} className="ttl ell" dir="auto">
          {name.trim() === '' ? 'No title' : name}
        </h2>
      </div>
      {isPhone ? null : (
        <>
          <button
            type="button"
            className="ico"
            aria-label={isBig ? 'Shrink details' : 'Expand details'}
            onClick={() => {
              panel.change({ isBig: !isBig });
            }}
          >
            <Icon name={isBig ? 'small' : 'big'} />
          </button>
          <button type="button" className="ico" aria-label="Close details" onClick={close}>
            <Icon name="cross" />
          </button>
        </>
      )}
    </header>
  );
};

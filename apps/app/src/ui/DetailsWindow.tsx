import type { ReactElement } from 'react';
import { useLayoutEffect, useRef } from 'react';

import { useDetails } from '../hooks/useDetails.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { useWindow } from '../hooks/useWindow.ts';
import type { DetailsProps } from './Details.tsx';
import { Details } from './Details.tsx';

// The details over the chat, where there is no room beside it.
export const DetailsWindow = (props: DetailsProps): ReactElement => {
  const { close, isBig } = useDetails(props.parts);
  // The keyboard of a phone leaves this much, or it would lie over what is typed.
  const visible = useWatched(props.parts.visible);
  const element = useWindow('[data-focus="details"]');
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus();
  }, []);
  return (
    <dialog
      ref={element}
      className={`settings details${isBig ? ' big' : ''}`}
      style={visible ?? undefined}
      aria-label="Details"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={close}
    >
      <Details {...props} {...{ title, close }} />
    </dialog>
  );
};

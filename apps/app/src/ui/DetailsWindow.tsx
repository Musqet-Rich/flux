import type { ReactElement } from 'react';
import { useLayoutEffect, useRef } from 'react';

import { useDetails } from '../hooks/useDetails.ts';
import { useWindow } from '../hooks/useWindow.ts';
import type { DetailsProps } from './Details.tsx';
import { Details } from './Details.tsx';

// The details over the chat, where there is no room beside it.
export const DetailsWindow = (props: DetailsProps): ReactElement => {
  const { close, isBig } = useDetails(props.parts);
  const element = useWindow('[data-focus="details"]');
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus();
  }, []);
  return (
    <dialog
      ref={element}
      className={`settings details${isBig ? ' big' : ''}`}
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

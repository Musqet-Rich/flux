import type { ReactElement, SyntheticEvent } from 'react';
import { useLayoutEffect, useRef } from 'react';

import { useDetails } from '../hooks/useDetails.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { useWindow } from '../hooks/useWindow.ts';
import type { DetailsProps } from './Details.tsx';
import { Details } from './Details.tsx';
import { Toast } from './Toast.tsx';

// React also hands on what happens to a window that was opened from in here.
const isOwn = ({ target, currentTarget }: SyntheticEvent): boolean => target === currentTarget;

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
        if (!isOwn(event)) return;
        event.preventDefault();
        close();
      }}
      onClose={(event) => {
        if (isOwn(event)) close();
      }}
    >
      <Details {...props} {...{ title, close }} />
      {/* It covers all that is not in it, also what is said of a change that was made here. */}
      <Toast places={props.parts.places} />
    </dialog>
  );
};

import type { ReactElement } from 'react';
import { useRef } from 'react';
import { flushSync } from 'react-dom';

import { useDetails } from '../hooks/useDetails.ts';
import type { DetailsProps } from './Details.tsx';
import { Details } from './Details.tsx';

// The details in a column beside the chat, where there is room.
export const DetailsAside = (props: DetailsProps): ReactElement => {
  const { close } = useDetails(props.parts);
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <aside className="right" aria-label="Details">
      <Details
        {...props}
        title={title}
        close={() => {
          // The chat may be behind it, and can take the focus only once it is not.
          flushSync(close);
          document.querySelector<HTMLElement>('[data-focus="details"]')?.focus();
        }}
      />
    </aside>
  );
};

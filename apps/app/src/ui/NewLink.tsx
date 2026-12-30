import type { ReactElement } from 'react';

// How to get a pairing link.
export const NewLink = (): ReactElement => (
  <ol>
    <li>
      On the computer that runs Flux, run <code>fluxd pair</code>.
    </li>
    <li>
      Open the link it shows in this browser, or put it in the field below. It works once, for ten
      minutes.
    </li>
  </ol>
);

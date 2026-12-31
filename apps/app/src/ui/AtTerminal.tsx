import type { ReactElement } from 'react';

// For a box that this app cannot ask.
export const AtTerminal = (): ReactElement => (
  <p>
    It cannot be updated from this app. On that computer, run <code>fluxd update</code>.
  </p>
);

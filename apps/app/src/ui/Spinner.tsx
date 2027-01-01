import type { ReactElement } from 'react';

// Something runs. The words beside it say so too, so a screen reader passes over it.
export const Spinner = (): ReactElement => (
  <i className="dot run" aria-hidden="true">
    <i />
    <i />
  </i>
);

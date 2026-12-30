import type { ReactElement } from 'react';

import { Icon } from './Icon.tsx';

// Opens what there is to know and to change of a session. On a phone it is the drawing alone.
export const DetailsButton = ({ open }: { open: () => void }): ReactElement => (
  <button
    type="button"
    className="btn to-details"
    aria-label="Details"
    data-focus="details"
    onClick={open}
  >
    <Icon name="panel" />
    <span>Details</span>
  </button>
);

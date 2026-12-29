import type { ReactElement } from 'react';

// Drawn for Flux, on a field of 24 by 24.
const drawings = {
  back: 'M19 12H5M11 6l-6 6 6 6',
  chevron: 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  send: 'M12 19V5M6 11l6-6 6 6',
  cross: 'M6 6l12 12M18 6L6 18',
} as const;

// Says nothing to a screen reader: what it is on has the label.
export const Icon = ({ name }: { name: keyof typeof drawings }): ReactElement => (
  <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true">
    <path d={drawings[name]} />
  </svg>
);

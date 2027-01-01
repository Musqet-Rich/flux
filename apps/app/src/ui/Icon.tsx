import type { ReactElement } from 'react';

import { drawings } from './drawings.ts';

export type IconName = keyof typeof drawings;

// Says nothing to a screen reader: what it is on has the label.
export const Icon = ({ name }: { name: IconName }): ReactElement => (
  <svg className={`icon icon-${name}`} viewBox="0 0 256 256" aria-hidden="true">
    <path d={drawings[name]} />
  </svg>
);

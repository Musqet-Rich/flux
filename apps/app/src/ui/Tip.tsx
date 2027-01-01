import type { ReactElement } from 'react';

import { useTip } from '../hooks/useTip.ts';

// The name of a button that shows only an icon, for whoever sees it. A screen reader has it already.
export const Tip = (): ReactElement => (
  <div ref={useTip()} className="tip small" popover="manual" aria-hidden="true" />
);

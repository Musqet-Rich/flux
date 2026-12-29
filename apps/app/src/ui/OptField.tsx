import type { ComponentProps, ReactElement } from 'react';

import { OptionSelect } from './OptionSelect.tsx';

// One of the things to choose for a new session.
export const OptField = <T,>({
  label,
  ...select
}: ComponentProps<typeof OptionSelect<T>> & { label: string }): ReactElement => (
  <label>
    {label}
    <OptionSelect {...select} />
  </label>
);

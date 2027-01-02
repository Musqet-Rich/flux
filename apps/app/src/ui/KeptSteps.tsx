import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';

import { openStepsContext } from '../page/open-steps-context.ts';
import { OpenSteps } from '../page/open-steps.ts';

// One chat, in which the steps of a turn stay as they are when it ends.
export const KeptSteps = ({ children }: { children: ReactNode }): ReactElement => {
  const [steps] = useState(() => new OpenSteps());
  return <openStepsContext.Provider value={steps}>{children}</openStepsContext.Provider>;
};

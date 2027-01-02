import { createContext } from 'react';

import type { OpenSteps } from './open-steps.ts';

// Missing where steps are drawn in one place only, so that nothing is handed on.
export const openStepsContext = createContext<OpenSteps | undefined>(undefined);

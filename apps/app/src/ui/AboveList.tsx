import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { LeadsWait } from './LeadsWait.tsx';
import { OpenRemovals } from './OpenRemovals.tsx';

// What is not over yet and is about more than one session.
export const AboveList = ({ parts }: { parts: AppParts }): ReactElement => (
  <>
    <OpenRemovals parts={parts} />
    <LeadsWait parts={parts} />
  </>
);

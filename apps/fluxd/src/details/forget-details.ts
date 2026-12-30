import { setImmediate as pause } from 'node:timers/promises';

import type { Details } from './details.ts';

// Deletes the details of a session. Everything else goes on between two steps.
export const forgetDetails = async (
  details: Pick<Details, 'forgetSome'>,
  session: string,
): Promise<void> => {
  await pause();
  if (details.forgetSome(session)) await forgetDetails(details, session);
};

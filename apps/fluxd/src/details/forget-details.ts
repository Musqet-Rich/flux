import { setImmediate as pause } from 'node:timers/promises';

import type { Details } from './details.ts';
import { DetailsLeftError } from './details-left-error.ts';

// Deletes the details of a session, for as long as they may go. Everything else goes on between two
// steps. Rejects if some are left all the same: nothing else would find them once the log is erased.
export const forgetDetails = async (
  details: Pick<Details, 'forgetSome' | 'sessions'>,
  session: string,
  mayGo: () => boolean,
): Promise<void> => {
  await pause();
  if (!mayGo()) return;
  if (details.forgetSome(session)) {
    await forgetDetails(details, session, mayGo);
    return;
  }
  if (details.sessions().includes(session)) throw new DetailsLeftError();
};

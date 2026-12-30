import { rmSync } from 'node:fs';

import { piFiles } from './pi-files.ts';

// Deletes what Pi has kept of a session, for good, and what Flux wrote beside it. Its process has to
// be gone. Nothing else happens in fluxd between the answer of `mayGo` and the end. Throws if some of
// it cannot be deleted. Needs no Pi on this box.
export const erasePi = (histories: string, session: string, mayGo: () => boolean): void => {
  const { folder } = piFiles(histories, session);
  if (mayGo()) rmSync(folder, { recursive: true, force: true });
};

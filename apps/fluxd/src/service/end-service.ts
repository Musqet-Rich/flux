import { rmSync } from 'node:fs';

import type { Launchd } from './launchd.ts';
import type { OwnService } from './own-service.ts';

// Ends a service of this fluxd and takes its file away. Its fluxd has ended by then.
export const endService = async (
  { file, state }: Pick<OwnService, 'file' | 'state'>,
  launchd: Launchd,
): Promise<void> => {
  if (state !== undefined) await launchd.stop();
  rmSync(file, { force: true });
};

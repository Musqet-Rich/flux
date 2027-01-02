import { rmSync } from 'node:fs';

import type { Launchd } from './launchd.ts';
import type { OwnService } from './own-service.ts';

// Ends a service of this fluxd and takes its file away. Its fluxd has ended by then.
export const endService = async (
  service: Pick<OwnService, 'file' | 'state'>,
  launchd: Launchd,
): Promise<void> => {
  if (service.state !== undefined) await launchd.stop();
  rmSync(service.file, { force: true });
};

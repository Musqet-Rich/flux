import { rmSync } from 'node:fs';

import type { OwnService } from './own-service.ts';
import type { ServiceManager } from './service-manager.ts';

// Ends a service of this fluxd and takes its file away. Its fluxd has ended by then.
export const endService = async (
  service: Pick<OwnService, 'file' | 'state'>,
  launchd: Pick<ServiceManager, 'stop' | 'forget'>,
): Promise<void> => {
  if (service.state !== undefined) await launchd.stop();
  rmSync(service.file, { force: true });
  launchd.forget?.(service.file);
};

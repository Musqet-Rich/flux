import { holdFolder } from '../hold-folder.ts';
import { openDataFolder } from '../open-data-folder.ts';
import type { OwnService } from './own-service.ts';

// A fluxd that somebody started at a terminal on this folder would keep the service out. While the service
// runs on it, it is the service itself that has it.
export const refuseHeld = (data: string, now: OwnService, home: string): void => {
  const isOwn =
    now.state?.pid !== undefined &&
    now.settings !== undefined &&
    openDataFolder(now.settings.env, home) === data;
  if (!isOwn) holdFolder(data)();
};

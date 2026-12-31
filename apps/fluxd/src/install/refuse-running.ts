import { existsSync, realpathSync } from 'node:fs';

import { dataFolder } from '../data-folder.ts';
import { holdFolder } from '../hold-folder.ts';
import type { OwnService } from '../service/own-service.ts';
import { refuseHeld } from '../service/refuse-held.ts';
import { StartError } from '../start-error.ts';
import { onEnding } from './on-ending.ts';
import type { ServiceHere } from './service-here.ts';

const isOn = ({ state, settings }: OwnService, data: string, home: string): boolean => {
  if (state?.pid === undefined || settings === undefined) return false;
  try {
    return realpathSync.native(dataFolder(settings.env, home)) === data;
  } catch {
    return false;
  }
};

// Two fluxd on one box would spoil it, and none is moved while one has it. The service of this very place
// may have one that is kept, as the new fluxd starts it again.
export const refuseRunning = (
  {
    data,
    home,
    isKept,
  }: { readonly data: string; readonly home: string; readonly isKept: boolean },
  service: ServiceHere | undefined,
): void => {
  // An installed fluxd may never have had a box.
  if (!existsSync(data)) return;
  if (service !== undefined && isKept) {
    refuseHeld(data, service.now, home);
    return;
  }
  if (service?.isOurs === true && isOn(service.now, data, home)) {
    throw new StartError(
      `The service of fluxd is running on ${data}. Nothing was changed. End it first, and then type the same line again: ${service.toEnd}\n${onEnding}`,
    );
  }
  holdFolder(data)();
};

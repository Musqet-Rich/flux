import { StartError } from '../start-error.ts';
import { launchd } from './launchd.ts';
import type { ServiceManager } from './service-manager.ts';
import { systemdPrograms } from './systemd-programs.ts';
import { systemd } from './systemd.ts';

// launchd has the services of a Mac and systemd those of Linux, and each user has their own.
export const managerHere = (): ServiceManager => {
  const uid = process.getuid?.() ?? 0;
  const isMac = process.platform === 'darwin';
  const programs = isMac ? undefined : systemdPrograms();
  if (!isMac && programs === undefined) {
    throw new StartError(
      'there is no systemd here that fluxd could be a service of. Type `fluxd` in a terminal window instead, and leave that open.',
    );
  }
  if (uid === 0)
    throw new StartError('the service is yours and not of root. Type it without sudo.');
  return programs === undefined ? launchd(uid, '/bin/launchctl') : systemd(uid, programs);
};

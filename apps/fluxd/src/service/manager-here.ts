import { StartError } from '../start-error.ts';
import { launchd } from './launchd.ts';
import type { ServiceManager } from './service-manager.ts';
import { systemdPrograms } from './systemd-programs.ts';
import { systemd } from './systemd.ts';

// launchd has the services of a Mac and systemd those of Linux, and each user has their own.
// Only a test gives these.
export const managerHere = (
  uid = process.getuid?.() ?? 0,
  programsHere = systemdPrograms,
): ServiceManager => {
  const isMac = process.platform === 'darwin';
  const programs = isMac ? undefined : programsHere();
  if (!isMac && programs === undefined) {
    throw new StartError(
      'there is no systemd here that fluxd could be a service of. Type `fluxd` in a terminal window instead, and leave that open.',
    );
  }
  if (uid === 0)
    throw new StartError('the service is yours and not of root. Type it without sudo.');
  return programs === undefined ? launchd(uid, '/bin/launchctl') : systemd(uid, programs);
};

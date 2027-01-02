import { launchd } from '../service/launchd.ts';
import type { ServiceManager } from '../service/service-manager.ts';
import { systemd } from '../service/systemd.ts';
import type { ToInstallFluxd } from './to-install.ts';

// What can run fluxd as a service here, or nothing where it has to be started by hand.
export const managerOf = ({
  platform,
  uid,
  launchctl,
  systemd: programs,
}: ToInstallFluxd): ServiceManager | undefined => {
  if (uid === undefined) return undefined;
  if (platform === 'darwin') return launchd(uid, launchctl);
  return programs === undefined ? undefined : systemd(uid, programs);
};

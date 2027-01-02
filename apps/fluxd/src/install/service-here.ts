import { type OwnService, ownService } from '../service/own-service.ts';
import type { ServiceManager } from '../service/service-manager.ts';
import { StartError } from '../start-error.ts';
import { managerOf } from './manager-of.ts';
import type { Places } from './places-in.ts';
import type { ToInstallFluxd } from './to-install.ts';

export interface ServiceHere {
  readonly now: OwnService;
  // Whether it is more than a file, and is that of the fluxd in these places.
  readonly isOurs: boolean;
  // Ends it, also when there is no fluxd any more to do that with. Its file stays, as that says which data
  // folder it had.
  readonly toEnd: string;
}

// systemd may not answer in this shell. That keeps nobody from having the program, and `fluxd service install`
// says it in the end. The file is read all the same.
const answering = (manager: ServiceManager): ServiceManager =>
  manager.name === 'launchd'
    ? manager
    : {
        ...manager,
        state: () => {
          let found: ReturnType<ServiceManager['state']>;
          try {
            found = manager.state();
          } catch (error) {
            if (!(error instanceof StartError)) throw error;
          }
          return found;
        },
      };

// The service that is there, or nothing where a system has none.
export const serviceHere = (at: ToInstallFluxd, places: Places): ServiceHere | undefined => {
  const manager = managerOf(at);
  if (manager === undefined) return undefined;
  const now = ownService({ home: at.home, launchd: answering(manager) }, places.starter);
  const isOurs = now.state !== undefined && now.settings !== undefined && now.trouble === undefined;
  return { now, isOurs, toEnd: manager.toEnd };
};

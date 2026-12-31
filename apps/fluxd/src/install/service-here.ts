import { launchd } from '../service/launchd.ts';
import { type OwnService, ownService } from '../service/own-service.ts';
import type { Places } from './places-in.ts';
import type { ToInstallFluxd } from './to-install.ts';

export interface ServiceHere {
  readonly now: OwnService;
  // Whether launchd has it, and it is that of the fluxd in these places.
  readonly isOurs: boolean;
  // Ends it, also when there is no fluxd any more to do that with. Its file stays, as that says which data
  // folder it had.
  readonly toEnd: string;
}

// The service that is there, or nothing where a system has none.
export const serviceHere = (at: ToInstallFluxd, places: Places): ServiceHere | undefined => {
  if (at.platform !== 'darwin' || at.uid === undefined) return undefined;
  const known = launchd(at.uid, at.launchctl);
  const now = ownService({ home: at.home, launchd: known }, places.starter);
  const isOurs = now.state !== undefined && now.settings !== undefined && now.trouble === undefined;
  return { now, isOurs, toEnd: `launchctl bootout ${known.service}` };
};

import { checkFolders } from './check-folders.ts';
import { boxOrder, type BoxWord } from './box-order.ts';
import { envForService } from './env-for-service.ts';
import { type BoxThere, lookAtBox } from './look-at-box.ts';
import { lookAtTarget } from './look-at-target.ts';
import type { Installed } from './what-is-installed.ts';
import { type Places, placesIn } from './places-in.ts';
import { refuseHere } from './refuse-here.ts';
import { serviceHere } from './service-here.ts';
import type { ToInstallFluxd } from './to-install.ts';

export interface Ready {
  readonly places: Places;
  // As the service will have it: what is set here, and what a service that is there keeps.
  readonly env: NodeJS.ProcessEnv;
  readonly box: BoxThere;
  // What was asked for, if a box is there.
  readonly word: BoxWord | undefined;
}

// All that can be known before anything is loaded: that fluxd can be installed here, or what is there
// already. Changes nothing, and throws a StartError that says what is in the way.
export const lookFirst = async (at: ToInstallFluxd): Promise<Ready | { already: Installed }> => {
  const word = boxOrder.read(at.args);
  refuseHere(at);
  const places = placesIn(at.home);
  checkFolders(at.home, places);
  const already = lookAtTarget(places, at.version, at.keys);
  if (already !== undefined) return { already };
  const service = serviceHere(at, places);
  const env = envForService(at.env, service);
  const box = await lookAtBox({ ...at, env });
  boxOrder.check(at, service, { box, word });
  return { places, env, box, word };
};

import { boxOrder, type Decided } from './box-order.ts';
import { envForService } from './env-for-service.ts';
import { lookAtBox } from './look-at-box.ts';
import { lookAtProgramThere } from './look-at-program-there.ts';
import type { Installed } from './what-is-installed.ts';
import { type Places, placesIn } from './places-in.ts';
import { refuseHere } from './refuse-here.ts';
import { serviceHere } from './service-here.ts';
import type { ToInstallFluxd } from './to-install.ts';

export interface Ready extends Decided {
  readonly places: Places;
  // As the service will have it: what is set here, and what a service that is there keeps.
  readonly env: NodeJS.ProcessEnv;
  readonly keepLine: string;
  // Where the service will have its file, if there can be one.
  readonly serviceFile: string | undefined;
}

// All that can be known before anything is loaded: that fluxd can be installed here, or what is there
// already. Changes nothing, and throws a StartError that says what is in the way.
export const lookFirst = async (at: ToInstallFluxd): Promise<Ready | { already: Installed }> => {
  const word = boxOrder.read(at.args);
  refuseHere(at);
  const places = placesIn(at.home);
  const there = lookAtProgramThere(at, places, word);
  if ('already' in there) return there;
  const service = serviceHere(at, places);
  const env = envForService(at.env, service);
  const box = await lookAtBox({ ...at, env });
  boxOrder.check(at, service, { box, word, isMend: there.isMend, had: there.had });
  return { places, env, box, word, serviceFile: service?.now.file, ...there };
};

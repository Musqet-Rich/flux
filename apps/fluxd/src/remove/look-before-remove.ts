import { type Places, placesIn } from '../install/places-in.ts';
import { refuseHeld } from '../service/refuse-held.ts';
import { refuseSession } from '../service/refuse-session.ts';
import { StartError } from '../start-error.ts';
import { type BoxThere, boxThere } from './box-there.ts';
import { type ProgramToRemove, programToRemove } from './program-to-remove.ts';
import { refuseBeside } from './refuse-beside.ts';
import { refuseLoss } from './refuse-loss.ts';
import { type ServiceToRemove, serviceToRemove } from './service-to-remove.ts';
import type { ToRemove } from './to-remove.ts';

export interface ReadyToRemove extends ProgramToRemove, ServiceToRemove {
  readonly places: Places;
  readonly box: BoxThere;
}

// All that can be known to be in the way, before anything is changed. It is done twice: before the person is
// asked, and with the lock after that.
export const lookBeforeRemove = async (at: ToRemove): Promise<ReadyToRemove> => {
  const { env, home, uid } = at;
  refuseSession(env);
  if (uid === 0) {
    throw new StartError('fluxd is of one user, and not of root. Type it without sudo.');
  }
  const places = placesIn(home);
  const program = programToRemove(at.program(), places);
  const its = serviceToRemove(at, places.starter);
  refuseLoss(its, places.versions);
  await refuseBeside(places.versions, its.service);
  const box = boxThere(its.data);
  // That makes a file in it.
  if (box.isOurs) refuseHeld(its.data, its.service ?? { file: '' }, home);
  return { places, box, ...program, ...its };
};

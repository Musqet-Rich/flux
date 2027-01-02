import { type Places, placesIn } from '../install/places-in.ts';
import { refuseHeld } from '../service/refuse-held.ts';
import { type BoxThere, boxThere } from './box-there.ts';
import { type ProgramToRemove, programToRemove } from './program-to-remove.ts';
import { refuseBeside } from './refuse-beside.ts';
import { refuseData } from './refuse-data.ts';
import { refuseLoss } from './refuse-loss.ts';
import { refuseWho } from './refuse-who.ts';
import { type ServiceToRemove, serviceToRemove } from './service-to-remove.ts';
import type { ToRemove } from './to-remove.ts';

export interface ReadyToRemove extends ProgramToRemove, ServiceToRemove {
  readonly places: Places;
  readonly box: BoxThere;
}

// All that can be known to be in the way, before anything is changed. It is done twice: before the person is
// asked, and with the lock after that.
export const lookBeforeRemove = async (at: ToRemove): Promise<ReadyToRemove> => {
  const { home } = at;
  refuseWho(at);
  const places = placesIn(home);
  const program = programToRemove(at.program(), places);
  const its = serviceToRemove(at, places.starter);
  refuseLoss(its, places.versions, at.isWithData);
  await refuseBeside(places.versions, its.service);
  const box = boxThere(its.data);
  const ready = { places, box, ...program, ...its };
  if (at.isWithData) refuseData(ready, home);
  // That makes a file in it.
  if (box.isOurs) refuseHeld(its.data, its.service ?? { file: '' }, home);
  return ready;
};

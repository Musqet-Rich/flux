import { endService } from '../service/end-service.ts';
import type { DataToTake } from './data-to-take.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import { refuseNotAsShown } from './refuse-not-as-shown.ts';
import type { Removed } from './remove-text.ts';
import { takeData } from './take-data.ts';
import { takeFolders } from './take-folders.ts';
import { takeProgram } from './take-program.ts';
import type { ToRemove } from './to-remove.ts';

// For who has the lock, has looked with it, and has a yes if one is needed. The program goes last, as it is
// what one types this to again. `letGo` gives the lock back. `plan`: what of
// the data goes, if the person has agreed to that. Then nothing of it goes as long as anything still runs.
export const takeAll = async (
  at: ToRemove,
  ready: ReadyToRemove,
  letGo: () => void,
  plan?: DataToTake,
): Promise<Removed> => {
  const { places, lines, service, data, box } = ready;
  const { launchd } = at;
  const hasEnded = service !== undefined && launchd !== undefined;
  const agents = await at.endAgents(box.boxes, async () => {
    if (hasEnded) await endService(service, launchd);
  });
  if (plan !== undefined) await refuseNotAsShown(at, ready, agents, plan);
  const dataTaken = plan && (await takeData(plan, at));
  const taken = takeProgram(places, data);
  const empty = takeFolders(places, lines, letGo);
  const stays = hasEnded ? launchd.stays?.() : undefined;
  return { agents, data: dataTaken, ...taken, empty, stays };
};

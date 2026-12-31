import { endService } from '../service/end-service.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import type { Removed } from './remove-text.ts';
import { takeFolders } from './take-folders.ts';
import { takeProgram } from './take-program.ts';
import type { ToRemove } from './to-remove.ts';

// For who has the lock, has looked with it, and has a yes if one is needed. The program goes last, as it is
// what one types this to again. `letGo` gives the lock back.
export const takeAll = async (
  { launchd, endAgents }: Pick<ToRemove, 'launchd' | 'endAgents'>,
  { places, lines, service, data, box }: ReadyToRemove,
  letGo: () => void,
): Promise<Removed> => {
  const agents = await endAgents(box.boxes, async () => {
    if (service !== undefined && launchd !== undefined) await endService(service, launchd);
  });
  const taken = takeProgram(places, data);
  return { agents, ...taken, empty: takeFolders(places, lines, letGo) };
};

import { dataFolder } from '../data-folder.ts';
import { StartError } from '../start-error.ts';
import { programLock } from '../update/program-lock.ts';
import { agreed } from './agreed.ts';
import { cutOff } from './cut-off.ts';
import { looked } from './looked.ts';
import { refuseChanged } from './refuse-changed.ts';
import { removeText } from './remove-text.ts';
import { takeAll } from './take-all.ts';
import type { ToRemove } from './to-remove.ts';

// Takes away what an installation put there, and the service. The data stays (ADR 0069), unless the person asks
// for that too and says yes to the whole list. Gives the exit code, and throws a StartError if it cannot be
// done.
export const removeFluxd = async (at: ToRemove): Promise<number> => {
  const ready = await looked.before(at);
  const plan = at.isWithData ? await looked.data(at, ready) : undefined;
  if (!(await agreed(at, ready, plan))) {
    at.print('Nothing was changed.\n');
    return 1;
  }
  const letGo = programLock(ready.places.program);
  if (letGo === undefined) {
    throw new StartError(
      'an update or an installation is under way. Nothing was changed. Wait until it is done, and then type the same again.',
    );
  }
  try {
    // The question can have been open for hours.
    const now = await looked.before(at);
    refuseChanged(ready, now, at.isWithData);
    const removed = await takeAll(at, now, letGo, plan);
    const isElsewhere = now.data !== dataFolder({}, at.home);
    at.print(removeText.end(now, removed, isElsewhere));
    const { kept, unknown, agents, data } = removed;
    const odd = [kept, unknown, agents.running, data?.foreign, data?.disks];
    return odd.every((one) => (one ?? []).length === 0) && data?.isTold !== false ? 0 : 1;
  } catch (error) {
    throw cutOff(at, ready, error);
  } finally {
    letGo();
  }
};

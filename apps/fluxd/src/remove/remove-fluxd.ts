import { dataFolder } from '../data-folder.ts';
import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import { programLock } from '../update/program-lock.ts';
import { lookBeforeRemove, type ReadyToRemove } from './look-before-remove.ts';
import { refuseChanged } from './refuse-changed.ts';
import { removeText } from './remove-text.ts';
import { takeAll } from './take-all.ts';
import type { ToRemove } from './to-remove.ts';

// Nothing is changed by a look, so what the system says against one is no trouble with a deletion.
const look = async (at: ToRemove): Promise<ReadyToRemove> => {
  try {
    return await lookBeforeRemove(at);
  } catch (error) {
    const code = errorCode(error);
    if (code === undefined) throw error;
    const path = error instanceof Error && 'path' in error ? String(error.path) : 'something';
    throw new StartError(`${path} could not be read (${code}). Nothing was changed.`);
  }
};

// Gives whether to go on. Nobody is asked if nothing is cut off by it.
const agreed = async (at: ToRemove, { service, data }: ReadyToRemove): Promise<boolean> => {
  if (service?.state?.pid === undefined) return true;
  const sessions = await at.atWork(data);
  if (sessions?.length === 0) return true;
  const text = removeText.question(sessions);
  if (at.ask === undefined) {
    throw new StartError(
      `${text}\nOnly a person at a terminal can say yes, without a pipe or a file. Nothing was changed.`,
    );
  }
  return at.ask(text);
};

const again = ({ places }: ReadyToRemove): string =>
  `Once that is mended, type the same again. If there is no fluxd any more to type it to, install it once more, which goes on with what is in ${places.program}, and then type: fluxd remove`;

// Takes away what an installation put there, and the service. The data stays (ADR 0069). Gives the exit code,
// and throws a StartError if it cannot be done.
export const removeFluxd = async (at: ToRemove): Promise<number> => {
  const ready = await look(at);
  if (!(await agreed(at, ready))) {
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
    const now = await look(at);
    refuseChanged(ready, now);
    const removed = await takeAll(at, now, letGo);
    const isElsewhere = now.data !== dataFolder({}, at.home);
    at.print(removeText.end(now, removed, isElsewhere));
    const { kept, unknown, agents } = removed;
    return kept.length + unknown.length + agents.running.length === 0 ? 0 : 1;
  } catch (error) {
    const code = errorCode(error);
    if (code === undefined) throw error;
    throw new StartError(`something could not be deleted (${code}). ${again(ready)}`);
  } finally {
    letGo();
  }
};

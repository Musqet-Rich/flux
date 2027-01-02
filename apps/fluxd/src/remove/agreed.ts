import { StartError } from '../start-error.ts';
import { dataText } from './data-text.ts';
import type { DataToTake } from './data-to-take.ts';
import type { ReadyToRemove } from './look-before-remove.ts';
import { removeText } from './remove-text.ts';
import type { ToRemove } from './to-remove.ts';

const nobody =
  'Only a person at a terminal can say yes, without a pipe or a file. Nothing was changed.';

// With the data: shows all that goes and stays, and then asks in any case.
const agreedToAll = async (
  at: ToRemove,
  { service, data }: ReadyToRemove,
  plan: DataToTake,
): Promise<boolean> => {
  const sessions = service?.state?.pid === undefined ? [] : await at.atWork(data);
  at.print([dataText.plan(plan), ...removeText.atWork(sessions), ''].join('\n'));
  if (at.askForGood === undefined) throw new StartError(nobody);
  return at.askForGood(dataText.question(data));
};

// Nobody is asked if nothing is cut off by it.
const agreedToFluxd = async (at: ToRemove, { service, data }: ReadyToRemove): Promise<boolean> => {
  if (service?.state?.pid === undefined) return true;
  const sessions = await at.atWork(data);
  if (sessions?.length === 0) return true;
  const text = removeText.question(sessions);
  if (at.ask === undefined) {
    throw new StartError(`${text}\n${nobody}`);
  }
  return at.ask(text);
};

// Whether the person wants it to go on. `plan`: what of the data goes too.
export const agreed = (at: ToRemove, ready: ReadyToRemove, plan?: DataToTake): Promise<boolean> =>
  plan === undefined ? agreedToFluxd(at, ready) : agreedToAll(at, ready, plan);

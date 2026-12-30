import { setImmediate } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void;

// Has Node forget at once all that nobody needs any more. Not a test itself.
export const collectGarbage = async (): Promise<void> => {
  // What was looked at in this turn stays until it is over.
  await setImmediate();
  collect();
};

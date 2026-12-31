import { lookAlways } from './look-always.ts';
import { startBox } from './start-box.ts';

// A box that does what is due as soon as something is written.
export const watchedBox: typeof startBox = (...asked) => {
  const box = startBox(...asked);
  lookAlways(box);
  return box;
};

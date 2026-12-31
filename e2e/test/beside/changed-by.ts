import { atRest } from './at-rest.ts';
import type { Place } from './look-at.ts';
import { lookAt } from './look-at.ts';
import { mustSay } from './must-say.ts';

// Does something, and gives all of this place that is another one after it. It has to come to rest first:
// what it still does of its own accord would count as done by the other one.
export const changedBy =
  (placeOf: () => Place) =>
  async (act: () => Promise<unknown>): Promise<string[]> => {
    await atRest(placeOf);
    const place = placeOf();
    const before = mustSay(await lookAt.now(place));
    await act();
    return lookAt.differences(before, await lookAt.now(place));
  };

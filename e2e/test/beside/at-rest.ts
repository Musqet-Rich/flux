import { runningService } from '../running-service.ts';
import type { Place, Seen } from './look-at.ts';
import { lookAt } from './look-at.ts';

// With the pauses between them they take a second or more.
const looks = 6;

// Until nothing of this place changes by itself any more. fluxd answers first and does the rest a moment
// later: what was said goes into its search index after 0.2 seconds. If it goes on for `most` looks, that
// is an error which names what changed last.
export const atRest = async (placeOf: () => Place, most = 50): Promise<void> => {
  let same = new Array<Seen>();
  let changed = new Array<string>();
  let left = most;
  await runningService.until('it is at rest', async () => {
    const now = await lookAt.now(placeOf());
    const last = same.at(-1);
    const found = last === undefined ? [] : lookAt.differences(last, now);
    if (found.length > 0) [same, changed] = [[], found];
    same.push(now);
    if (same.length === looks) return true;
    left -= 1;
    if (left > 0) return null;
    throw new TypeError(`it does not come to rest by itself: ${changed.join(', ')}`);
  });
};

import type { Place, Seen } from './look-at.ts';
import { lookAt } from './look-at.ts';
import { mustSay } from './must-say.ts';

const told = async (asks: Place['asks']): Promise<Seen> =>
  new Map(
    await Promise.all(
      Object.entries(asks).map(
        async ([name, ask]) => [`answer ${name}`, JSON.stringify(await ask())] as const,
      ),
    ),
  );

// Keeps what is said of a service now, and gives what says later what has become another. `changedBy` looks
// right after each act, and its next look begins anew. What happens in between, only this sees.
export const heldService = async (asks: Place['asks']): Promise<() => Promise<string[]>> => {
  const before = mustSay(await told(asks));
  return async () => lookAt.differences(before, await told(asks));
};

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { processNumber } from './process-number.ts';

type Fluxd = (...args: readonly string[]) => { status: number | null; said: string };

const pause = 200;
// Until it is so. launchd waits up to 10 seconds before it starts anything again.
const until = async <T>(
  what: string,
  look: () => T | null | Promise<T | null>,
  looks = 200,
): Promise<T> => {
  const found = await look();
  if (found !== null) return found;
  assert.ok(looks > 0, `it did not come to this: ${what}`);
  await delay(pause);
  return until(what, look, looks - 1);
};

// Of the fluxd that has started and answers, but not this one.
const pidOf = ({ fluxd }: { readonly fluxd: Fluxd }, not?: number): Promise<number> =>
  until('fluxd runs as the service', () => {
    if (fluxd('members').status !== 0) return null;
    const told = /runs, as process (\S+)/u.exec(fluxd('service', 'status').said)?.[1];
    if (told === undefined) return null;
    const found = processNumber(told.replace(/\D+$/u, ''));
    return found === not ? null : found;
  });

export const runningService = { until, pidOf };

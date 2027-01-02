import type { BoxPresence } from '@flux/protocol';
import { vi } from 'vitest';

import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import type { Reached } from './app-line.ts';

// What a box tells this app of another one, once it is so. A test that waits for two of these is not over
// before this says what was missing.
export const untilBox = (
  app: CheckApp,
  other: Reached,
  isSo: (presence: BoxPresence) => boolean,
): Promise<BoxPresence> =>
  vi.waitFor(
    async () => {
      const all = (await app.ask('values.list', {})).flatMap(({ boxes }) => boxes);
      const found = all.find(({ box }) => box === other.id);
      if (found === undefined || !isSo(found)) throw new TypeError(JSON.stringify(all));
      return found;
    },
    { interval: 50, timeout: 9000 },
  );

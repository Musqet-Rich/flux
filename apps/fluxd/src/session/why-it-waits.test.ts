import { expect, test } from 'vitest';

import type { SessionLog } from './session-log.ts';
import { whyItWaits } from './why-it-waits.ts';

test('why a session waits is written once, and again when it is something else', () => {
  const state = { run: 'waiting_for_account', why: 'no_account', doing: 'none' } as const;
  const kinds = { change: () => ({ kind: 'session.state' }), entry: () => ({ kind: 'note' }) };
  const log = { state: () => state, ...kinds } as unknown as SessionLog;
  const { run, why } = state;
  expect(whyItWaits(log, { run, why }, 'More about it.')).toEqual([]);
  expect(whyItWaits(log, { run, why: 'service' }, 'More about it.')).toHaveLength(2);
});

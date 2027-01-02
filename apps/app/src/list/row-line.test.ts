import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { box } from '../../test/hand-line.ts';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { findSession } from './find-session.ts';
import { inbox } from './inbox.ts';
import { rowLine } from './row-line.ts';

const options = { now: noon, settleAfter: 3, director: null, leads: new Set<string>() };
const values = boxValues(
  ['account.using', { account: 'plan' }],
  ['account.state', { account: 'plan', signedIn: true, outUntil: noon + 3_600_000, readAt: noon }],
);
const waiting = (why: string, owner = box): ReturnType<typeof madeRow> =>
  madeRow('one', { owner, state: madeState({ run: 'waiting_for_account', why }) });

test.each([
  ['no_account', box, 'Account used up, back at 13:00'],
  ['no_account', 'box-box-box-box-box-02', 'No account can be used now'],
  ['service', box, 'The service cannot be reached'],
])('a row that waits for %s on %s', (why, owner, line) => {
  const row = waiting(why, owner);
  const shown = inbox([row], { ...options, values });
  const lines = Object.values(shown)
    .flat()
    .map((item) => rowLine.text(item, noon, false));
  expect(lines).toEqual([line]);
  expect(findSession(idOf('one'), [row], values, options)?.line).toBe(line);
});

import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import type { Standing } from './standing.ts';
import { inbox } from './inbox.ts';
import { needsText } from './needs-text.ts';

const director = idOf('boss');
const working = { state: madeState({ run: 'working' }) };
const asking = { state: madeState({ run: 'needs_you', why: 'question' }), reportsTo: 'director' };
const forYou = { ...asking, reportNeeds: 'operator' } as const;
const heldAt = (put: Standing) => ({ session: idOf('boss'), standing: put, since: noon });

const boss = madeRow('boss', working);
const done = madeRow('boss');

test.each([
  ['nothing is there', [], undefined, 'Nothing needs you.'],
  ['all are at work', [boss], undefined, 'Nothing needs you.'],
  ['the open one has finished', [done], heldAt('working'), 'It is the open session, below.'],
  [
    'the open one has finished, and one of its team asks',
    [done, madeRow('a', forYou)],
    heldAt('working'),
    'It is the open session, below. 1 in a team needs you too.',
  ],
  ['one of a team asks', [boss, madeRow('a', forYou)], undefined, '1 in a team needs you, below.'],
  [
    'two of a team ask',
    [boss, madeRow('a', forYou), madeRow('b', forYou)],
    undefined,
    '2 in a team need you, below.',
  ],
  [
    'one of a team waits for its manager',
    [boss, madeRow('a', asking)],
    undefined,
    'Nothing needs you.',
  ],
])('below "Needs you" when %s', (_name, rows, hold, said) => {
  const options = { now: noon, settleAfter: 3, leads: new Set<string>(), director, hold };
  expect(needsText(inbox(rows, options))).toBe(said);
});

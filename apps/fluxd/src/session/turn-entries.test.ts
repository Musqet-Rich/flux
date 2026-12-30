import { expect, test } from 'vitest';

import { noDetails } from '../../test/no-details.ts';
import { type GivenMessage, turnEntries } from './turn-entries.ts';
import { Turn } from './turn.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const givenMessage = (id: string): GivenMessage => ({
  item: {
    id,
    from: 'app:one',
    mode: 'queue',
    status: 'given',
    turn: null,
    message: null,
  },
  message: { text: 'hello' },
  sent: true,
  saidRead: false,
});

test.each([
  ['none of two was read', 'message', [A, B], [], 'nothing'],
  ['one was read and one was not', 'message', [A, B], [A], 'some'],
  ['both were read', 'message', [A, B], [A, B], 'some'],
  ['nothing was given', 'message', [], [], 'some'],
  // Its own work was cut, whatever it held besides.
  ['the agent opened it, and none was read', 'agent', [A], [], 'some'],
] as const)('what came of a cut turn: %s', (_, openedBy, ids, read, cameOf) => {
  const turn = new Turn(
    'a session',
    { id: 'a turn', openedBy },
    {
      live: () => {},
      details: noDetails,
    },
  );
  const given = ids.map((id) => givenMessage(id));
  const history = { read: new Set<string>(read), doubtful: false };
  expect(turnEntries.cameOf(turn, { given, history })).toBe(cameOf);
});

import { expect, test } from 'vitest';

import { box, made, session } from '../../test/hand-line.ts';
import { besideOf, madeCommand } from '../../test/made-beside.ts';
import type { Doer } from './chat-item.ts';
import { whoStopped } from './who-stopped.ts';

const [lead, director] = [`${box}-lead`, `${box}-director`];
const app = `app:${box}`;

// One thing after the other: `name by result`, with the turn for a Stop.
type Step = readonly [name: string, by: string, more?: { turn?: string; state?: string }];

const textsOf = ([name, by, more = {}]: Step, at: number): string[] => {
  const { turn = 't1', state = 'done' } = more;
  const [id, stamp] = [`c${String(at)}`, at * 10 + 10];
  const body = { id, to: session, name, args: { turn }, by, until: 9 };
  return [
    madeCommand('command', stamp, body),
    madeCommand('command.result', stamp + 1, { id, state }),
  ];
};

const message = ([, by]: Step, at: number): string => {
  const body = { id: `m${String(at)}`, from: by, turn: 't2', text: 'Go.' };
  return made({ seq: at * 10 + 10, kind: 'msg.user', body });
};

const isMessage = ([name]: Step): boolean => name === 'message';

const read = (steps: readonly Step[]): ReturnType<typeof whoStopped> => {
  const messages = steps.flatMap((one, at) => (isMessage(one) ? [message(one, at)] : []));
  const commands = steps.flatMap((one, at) => (isMessage(one) ? [] : textsOf(one, at)));
  return whoStopped(
    besideOf(messages),
    besideOf(commands),
    (id) => id === 'm1' && steps.length === 3,
  );
};

const refused = { state: 'refused' };
const stop = 'session.stop';
const byLead = `session:${lead}`;
const ofLead: Doer = { session: lead };

test.each<[string, Step[], Doer | undefined, Doer | undefined]>([
  ['the operator', [[stop, app]], 'operator', undefined],
  ['a manager', [[stop, byLead]], ofLead, undefined],
  ['nobody, as it was refused', [[stop, app, refused]], undefined, undefined],
  ['one that fluxd went down in', [[stop, app, { state: 'failed' }]], 'operator', undefined],
  ['one that is not over', [[stop, byLead, { state: 'started' }]], ofLead, undefined],
  [
    'both, the operator second',
    [
      [stop, byLead],
      [stop, app, refused],
    ],
    'operator',
    undefined,
  ],
  [
    'both, the operator first',
    [
      [stop, app],
      [stop, byLead, refused],
    ],
    'operator',
    undefined,
  ],
  [
    'both, but the operator had it go on before their own came',
    [
      [stop, byLead],
      ['session.continue', app],
      [stop, app, refused],
    ],
    ofLead,
    'operator',
  ],
  [
    'both, and what the operator had asked before is no start of it',
    [
      ['session.continue', app],
      [stop, byLead],
      [stop, app, refused],
    ],
    'operator',
    undefined,
  ],
  [
    'the operator for another turn',
    [
      [stop, byLead],
      [stop, app, { ...refused, turn: 't0' }],
    ],
    ofLead,
    undefined,
  ],
  [
    'then "Go on"',
    [
      [stop, byLead],
      ['session.continue', app],
    ],
    ofLead,
    'operator',
  ],
  [
    'then "send now"',
    [
      [stop, app],
      ['queue.now', app],
    ],
    'operator',
    'operator',
  ],
  [
    'then one that was refused',
    [
      [stop, app],
      ['queue.now', app, refused],
    ],
    'operator',
    undefined,
  ],
  [
    'then an order',
    [
      [stop, app],
      ['message', `session:${director}`],
    ],
    'operator',
    { session: director },
  ],
  [
    'then Flux',
    [
      [stop, app],
      ['message', 'flux'],
    ],
    'operator',
    undefined,
  ],
  [
    'then one only to be known, and an order',
    [
      [stop, app],
      ['message', byLead],
      ['message', `session:${director}`],
    ],
    'operator',
    { session: director },
  ],
  [
    'a start before it',
    [
      ['session.continue', byLead],
      [stop, app],
    ],
    'operator',
    undefined,
  ],
])('who stopped it, and who had it go on: %s', (_name, steps, by, startedBy) => {
  const found = read(steps).get('t1');
  expect([found?.by, found?.startedBy]).toEqual([by, startedBy]);
});

test('each turn has its own, and a message says by itself that it started one', () => {
  const steps: Step[] = [
    [stop, byLead],
    ['message', 'operator'],
    [stop, app, { turn: 't2' }],
    ['session.continue', byLead],
  ];
  expect([...read(steps)]).toEqual([
    ['t1', { by: ofLead, startedBy: 'operator', isByMessage: true }],
    ['t2', { by: 'operator', startedBy: ofLead, isByMessage: false }],
  ]);
  expect(whoStopped([], [], () => false).size).toBe(0);
});

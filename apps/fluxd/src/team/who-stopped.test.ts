import { expect, test } from 'vitest';

import { APP } from '../../test/box-log.ts';
import { teamWorld } from '../../test/team-world.ts';
import { whoStopped } from './who-stopped.ts';

type State = 'done' | 'started' | 'refused' | 'failed' | 'none';
type Sent = readonly [
  by: 'operator' | 'lead',
  name: string,
  state?: State | undefined,
  args?: object | undefined,
];

const stop = (by: 'operator' | 'lead', state?: State): Sent => [by, 'session.stop', state];
const send = (by: 'operator' | 'lead', more: object = {}, state?: State): Sent => [
  by,
  'session.send',
  state,
  { message: { text: 'go on' }, mode: 'queue', ...more },
];

const codes: Partial<Record<State, string>> = { refused: 'not_possible', failed: 'interrupted' };

// Who stopped a Builder that was sent this, one after the other. Its turn has ended like this.
const world = async (
  all: readonly Sent[],
  how: string | null = 'stopped',
  stopping?: string,
): Promise<string | undefined> => {
  const { log, add } = await teamWorld();
  const lead = add('its lead', 'director');
  const session = add('mine', lead);
  const ids = [...all.keys()].map((at) => `command-${String(at)}`);
  for (const [at, [by, name, , args = { turn: 'turn-1' }]] of all.entries()) {
    const sender = by === 'operator' ? { by: `app:${APP}` } : { by: `session:${lead}`, term: 1 };
    const body = { id: ids[at], to: session, name, args, until: 9000, ...sender };
    log.append([{ kind: 'command', body }]);
  }
  log.append(
    all.flatMap(([, , state = 'done'], at) =>
      state === 'none'
        ? []
        : [
            {
              kind: 'command.result' as const,
              body: { id: ids[at], state, code: codes[state] ?? null },
            },
          ],
    ),
  );
  const ended = { turn: 'turn-1', how, read: [], account: null };
  if (how !== null) log.append([{ kind: 'turn.ended', session, term: 1, body: ended }]);
  const stopped = whoStopped(log, session, stopping);
  expect([undefined, lead]).toContain(stopped?.session);
  return stopped?.who;
};

test.each<[string, readonly Sent[], string | undefined]>([
  ['nobody', [send('lead')], undefined],
  ['the operator', [stop('operator')], 'operator'],
  ['its manager', [stop('lead')], 'manager'],
  [
    'the operator, and then its manager for the same turn',
    [stop('operator'), stop('lead', 'refused')],
    'operator',
  ],
  [
    'its manager, and then the operator for the same turn',
    [stop('lead'), stop('operator', 'refused')],
    'operator',
  ],
  ['the operator, as fluxd ended part-way', [stop('operator', 'failed')], 'operator'],
  ['the operator, and that is under way', [stop('operator', 'started')], 'operator'],
  [
    'the operator, before an order that is only to be known',
    [stop('operator'), send('lead', { onlyToKnow: true })],
    'operator',
  ],
  [
    'the operator, before an order that was refused',
    [stop('operator'), send('lead', {}, 'refused')],
    'operator',
  ],
  ['nobody, since an order', [stop('operator'), send('lead')], undefined],
  [
    'nobody, since a "go on"',
    [stop('lead'), ['operator', 'session.continue', 'done', {}]],
    undefined,
  ],
  [
    'nobody, since a "send now"',
    [stop('lead'), ['operator', 'queue.now', 'done', { message: 'm' }]],
    undefined,
  ],
  [
    'its manager, after an order that followed a Stop of the operator',
    [stop('operator'), send('lead'), stop('lead')],
    'manager',
  ],
])('stopped by %s', async (_, all, who) => {
  expect(await world(all)).toBe(who);
});

test('a refused Stop of a turn that ended in another way changes nothing', async () => {
  expect(await world([stop('operator', 'refused')], 'finished')).toBeUndefined();
});

test.each(['finished', 'failed', 'out', 'cut'])(
  'both stopped a turn, and it ended as %s before that reached it',
  async (how) => {
    const refused = stop('operator', 'refused');
    expect(await world([stop('lead'), refused], how)).toBe('operator');
    expect(await world([stop('lead'), refused, send('lead')], how)).toBeUndefined();
    expect(await world([stop('lead'), send('lead'), refused], how)).toBe('operator');
    expect(await world([stop('lead', 'refused'), refused], how)).toBeUndefined();
  },
);

test('nor does one of its manager that was refused', async () => {
  expect(await world([stop('lead', 'refused')])).toBeUndefined();
});

test('both, while the end of that turn is only being written', async () => {
  const both = [stop('lead', 'started'), stop('operator', 'refused')];
  expect(await world(both, null)).toBe('operator');
  expect(await world([stop('operator', 'refused')], null)).toBeUndefined();
  expect(await world([stop('operator', 'refused')], null, 'turn-1')).toBe('operator');
});

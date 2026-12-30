import { expect, test } from 'vitest';

import { APP } from '../../test/box-log.ts';
import { drafts } from '../../test/drafts.ts';
import { type Asked, lastDone, readWorld } from '../../test/read-world.ts';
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
  expect([undefined, 'operator', lead]).toContain(stopped?.by);
  return stopped?.did === 'stopped' ? stopped.by.replace(lead, 'manager') : undefined;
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
  [
    'the operator, and then its manager for a later turn',
    [stop('operator'), ['lead', 'session.stop', 'done', { turn: 'turn-2' }]],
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

test.each(['finished', 'stopped'])(
  'nor does a late one of the operator, who has told it to go on in between: %s',
  async (how) => {
    const late = stop('operator', 'refused');
    expect(await world([stop('operator'), send('operator'), late], how)).toBeUndefined();
    expect(await world([stop('lead'), send('operator'), late], how)).toBeUndefined();
    // What began the turn is no such word.
    expect(await world([send('operator'), stop('lead'), late], how)).toBe('operator');
    expect(await world([stop('operator'), send('operator', {}, 'refused'), late], how)).toBe(
      'operator',
    );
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

const notPossible = { state: 'refused', code: 'not_possible' } as const;
const theTurn: Asked = { args: { turn: 't1' } };

test('who stopped a session, or had it go on since, is what came last', async () => {
  const { box, add, asked, manager, read } = await readWorld();
  const web = add('web', manager);
  const by = `session:${manager}`;
  const last = (): string | undefined => lastDone(box, web);
  expect(last()).toBeUndefined();
  asked(web, 'session.model');
  expect(last()).toBeUndefined();
  asked(web, 'session.stop', { ...theTurn, by });
  expect(last()).toBe(`stopped by ${manager}`);
  expect((await read()).text).toContain('Stopped by you just now.');
  asked(web, 'session.continue');
  expect(last()).toBe('started by operator');
  expect((await read()).text).not.toContain('Stopped');
  // It had begun to stop when fluxd went down.
  asked(web, 'session.stop', { ...theTurn, result: { state: 'failed', code: 'interrupted' } });
  expect(last()).toBe('stopped by operator');
  // Neither has it go on: one that is only to be known, and one that was refused.
  asked(web, 'session.send', { by, args: { message: { text: 'a' }, onlyToKnow: true } });
  asked(web, 'session.send', { by, args: { message: { text: 'a' } }, result: notPossible });
  expect((await read()).text).toContain(
    'Stopped by the operator just now: leave it unless they ask.',
  );
  asked(web, 'session.send', { by, args: { message: { text: 'a' } } });
  expect(last()).toBe(`started by ${manager}`);
  asked(web, 'session.stop', { ...theTurn, by: 'session:'.concat(add('boss of it')) });
  expect((await read()).text).toContain('Stopped by another session that leads it just now.');
  asked(web, 'queue.now');
  expect(last()).toBe('started by operator');
});

test('a Stop of the operator that came second for the same turn counts, and one for another does not', async () => {
  const { box, add, asked, manager } = await readWorld();
  const [web, api] = [add('web', manager), add('api', manager)];
  const by = `session:${manager}`;
  for (const [session, turn] of [
    [web, 't1'],
    [api, 't2'],
  ] as const) {
    asked(session, 'session.stop', { ...theTurn, by });
    asked(session, 'session.stop', { args: { turn }, result: notPossible });
    asked(session, 'session.stop', { ...theTurn, by, result: notPossible });
  }
  expect(lastDone(box, web)).toBe('stopped by operator');
  // Only the operator's does.
  const other = add('its lead before');
  asked(web, 'session.stop', { args: { turn: 't3' }, by: `session:${other}` });
  asked(web, 'session.stop', { args: { turn: 't3' }, by, result: notPossible });
  // The operator's holds all the same.
  expect(lastDone(box, web)).toBe('stopped by operator');
  const cms = add('cms', manager);
  asked(cms, 'session.stop', { args: { turn: 't3' }, by: `session:${other}` });
  asked(cms, 'session.stop', { args: { turn: 't3' }, by, result: notPossible });
  expect(lastDone(box, cms)).toBe(`stopped by ${other}`);
  asked(cms, 'session.stop', { args: { turn: 't4' }, by });
  expect(lastDone(box, cms)).toBe(`stopped by ${manager}`);
  expect(lastDone(box, api)).toBe(`stopped by ${manager}`);
});

test('the time is that of the Stop which counts', async () => {
  const { log, add } = await teamWorld();
  const session = add('mine', add('its lead', 'director'));
  const body = { to: session, name: 'session.stop', args: { turn: 't1' }, until: 9000 };
  const by = `session:${add('another', 'director')}`;
  log.append([{ kind: 'command', body: { ...body, id: 'first', by, term: 1 } }]);
  log.append([{ kind: 'command', body: { ...body, id: 'second', by: `app:${APP}` } }]);
  log.append([{ kind: 'command.result', body: { id: 'second', ...notPossible } }]);
  expect(whoStopped(log, session)).toEqual({
    did: 'stopped',
    by: 'operator',
    at: log.command('second')?.time,
  });
});

test.each([
  ['withdrawn or removed', 'removed', 'stopped'],
  ['still waiting', 'waiting', 'started'],
  ['given', 'given', 'started'],
])('an order after the Stop that is %s', async (_, status, did) => {
  const { box, add, asked, manager } = await readWorld();
  const web = add('web', manager);
  asked(web, 'session.stop', theTurn);
  asked(web, 'session.send', { by: `session:${manager}`, args: { message: { text: 'a' } } });
  const items = Array.from(box.store.commandsTo(web), ({ body }) =>
    drafts.queued(web, body.id, { status }),
  );
  box.store.append(items.slice(0, 1));
  expect(whoStopped(box.store, web)?.did).toBe(did);
});

test.each([
  ['an order that was held', { from: 'operator' }, 'started'],
  ['only something of Flux', { from: 'flux' }, 'stopped'],
])('one that was withdrawn, but its agent got %s with it', async (_, held, did) => {
  const { box, add, asked, manager } = await readWorld();
  const web = add('web', manager);
  const { append, commandsTo } = box.store;
  append([drafts.queued(web, 'before', { status: 'given' })]);
  asked(web, 'session.stop', theTurn);
  append([drafts.queued(web, 'held', { ...held, status: 'held' })]);
  asked(web, 'session.send', { args: { message: { text: 'a' } } });
  append(
    Array.from(commandsTo(web), ({ body }) =>
      drafts.queued(web, body.id, { status: 'removed' }),
    ).slice(0, 1),
  );
  expect(whoStopped(box.store, web)?.did).toBe('stopped');
  append([drafts.queued(web, 'held', { ...held, status: 'given' })]);
  expect(whoStopped(box.store, web)?.did).toBe(did);
});

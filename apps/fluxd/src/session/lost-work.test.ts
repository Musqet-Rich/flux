import type { QueueItem, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import type { Draft } from '../log/log-store.ts';
import { lostWork } from './lost-work.ts';
import { sessionLog } from './session-log.ts';

const WORK = '00000000-0000-4000-8000-000000000001';
const background = [{ id: WORK, title: 'npm run dev', since: 1 }];

type Change = (world: WakeWorld, session: string) => void;

// What is written of it, once this has become of it.
const written = async (state: Partial<SessionState>, change: Change): Promise<Draft[]> => {
  const world = await wakeWorld();
  const { log, now } = world;
  const session = world.add('a builder', world.add('its lead', 'director'));
  world.state(session, { background, ...state });
  change(world, session);
  const its = sessionLog({ box: BOX, log, now }, session);
  const gone = its.change({ background: null });
  return lostWork({ log: its, store: log, newId: () => 'new' }, gone);
};

// Whether the person sees it, and whether it is told to carry on.
const carriesOn = async (state: Partial<SessionState>, change: Change): Promise<boolean[]> => {
  const drafts = await written(state, change);
  return ['note', 'queue'].map((kind) => drafts.some((one) => one.kind === kind));
};

const nothing: Change = () => {};
const waits =
  (from: string, what?: string): Change =>
  ({ item }, session) => {
    const more = { ...(what !== undefined && { what }), message: { text: 'go' } };
    item(session, { id: 'one', from, status: 'waiting', ...more });
  };

test.each<[string, Partial<SessionState>, Change, boolean]>([
  ['at rest', {}, nothing, true],
  ['at rest, with an order that waits', {}, waits(`session:${BOX}-its-lead`), true],
  ['with a message of the operator that waits', {}, waits('operator'), false],
  ['in Needs you', { run: 'needs_you', why: 'question' }, nothing, false],
  ['without an account', { run: 'waiting_for_account', why: 'no_account' }, nothing, true],
  [
    'stopped',
    {},
    ({ stop, result }, session) => {
      stop(session, 't');
      result('stop-t-operator', 'done');
    },
    false,
  ],
  [
    'settled',
    {},
    ({ settle }, session) => {
      settle(session);
    },
    false,
  ],
  [
    'deleted',
    {},
    ({ erase }, session) => {
      erase(session);
    },
    false,
  ],
])(
  'one that is %s: the person sees it, and whether it goes on by itself',
  async (_, state, change, goesOn) => {
    expect(await carriesOn(state, change)).toEqual([true, goesOn]);
  },
);

test('without anything left running there is nothing to say', async () => {
  expect(await carriesOn({ background: null }, nothing)).toEqual([false, false]);
});

test('one that waits with a "carry on" already hears of it in that', async () => {
  const drafts = await written({ run: 'waiting_for_account' }, waits('flux', 'carry_on'));
  const items = drafts.filter(({ kind }) => kind === 'queue').map(({ body }) => body as QueueItem);
  expect(items).toMatchObject([
    {
      id: 'one',
      status: 'waiting',
      message: { text: 'go What you had left running has ended since: npm run dev.' },
    },
  ]);
});

const minutes = 60_000;

// It read this in a turn that ended so long ago.
const read =
  (what: string, ago: number): Change =>
  ({ item, log, pass }, session) => {
    item(session, { id: 'one', what });
    const body = { turn: 't', how: 'finished', reason: null, read: ['one'], usage: [] };
    log.append([{ kind: 'turn.ended', session, term: 1, body }]);
    pass(ago);
  };

test.each<[string, Change, boolean, string | undefined]>([
  ['a "carry on" a minute ago', read('carry_on', minutes), false, 'needs_you'],
  ['a "carry on" two hours ago', read('carry_on', 120 * minutes), true, undefined],
  ['a wake a minute ago', read('wake', minutes), true, undefined],
  [
    'a "carry on", and that had one of its own since,',
    (world, session) => {
      read('carry_on', minutes)(world, session);
      world.ended(session, 'own', 'finished');
    },
    false,
    'needs_you',
  ],
])(
  'one whose last turn read %s: whether it goes on again, or needs somebody',
  async (_, change, goesOn, run) => {
    const drafts = await written({}, change);
    expect(drafts.some(({ kind }) => kind === 'queue')).toBe(goesOn);
    const last = drafts.at(-1)?.body as SessionState;
    expect([last.run, last.background]).toEqual([run, null]);
  },
);

// It finished three turns on a "carry on", two hours apart, and this came between the second and the third.
const thrice =
  (between: Change): Change =>
  (world, session) => {
    const { item, log, pass } = world;
    const carry = (id: string): void => {
      item(session, { id, what: 'carry_on' });
      const body = { turn: id, how: 'finished', reason: null, read: [id], usage: [] };
      log.append([{ kind: 'turn.ended', session, term: 1, body }]);
      pass(120 * minutes);
    };
    carry('a');
    carry('b');
    between(world, session);
    pass(minutes);
    carry('c');
  };

test.each<[string, Change, boolean]>([
  ['nothing', nothing, false],
  [
    'a turn that was cut',
    ({ ended }, session) => {
      ended(session, 't', 'cut');
    },
    false,
  ],
  ['a turn that finished on something else', read('wake', 0), true],
  [
    'a turn that the agent opened itself',
    ({ ended }, session) => {
      ended(session, 't', 'finished');
    },
    false,
  ],
  [
    'an order that was read in a turn that was cut',
    ({ item, log }, session) => {
      item(session, { id: 'order', from: `session:${BOX}-its-lead` });
      const body = { turn: 't', how: 'cut', reason: null, read: ['order'], usage: [] };
      log.append([{ kind: 'turn.ended', session, term: 1, body }]);
    },
    true,
  ],
  [
    '"Go on" from the operator',
    ({ command }, session) => {
      command({ id: 'on', to: session, name: 'session.continue' });
    },
    true,
  ],
])(
  'one that carried on three times hours apart, with %s in between: whether it does again',
  async (_, between, goesOn) => {
    const drafts = await written({}, thrice(between));
    expect(drafts.some(({ kind }) => kind === 'queue')).toBe(goesOn);
  },
);

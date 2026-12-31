import type { EntryKind } from '@flux/protocol';

import type { Draft } from '../src/log/log-store.ts';
import type { Random } from '../src/log/test/random.ts';

export interface AboutSession {
  dice: Random;
  session: string;
  term: number;
  // The box that writes it.
  box: string;
  // A new name each time.
  next: (name: string) => string;
}

const app = `app:${'an-app'.padEnd(22, '_')}`;
const turns = ['t1', 't2', 't3'];

// So that the last words of the agent and its last report show in the row, too.
const state = ({ dice }: AboutSession): object => ({
  run: dice.pick(['needs_you', 'needs_you', 'needs_you', 'working', 'finished']),
  why: dice.pick(['question', 'question', 'failed']),
  doing: 'none',
  turn: { id: dice.pick(turns), openedBy: 'message' },
  answered: dice.pick([null, { turn: dice.pick(turns), model: 'a-model' }]),
});

const mark = ({ dice, next }: AboutSession): object =>
  dice.pick([
    { name: 'title', value: next('title') },
    { name: 'title', value: null },
    { name: 'place', value: { place: 'settled', at: dice.below(1_000_000) } },
    { name: 'order', value: dice.below(1000) },
    { name: 'seen', value: next('turn') },
  ]);

const report = ({ dice, next }: AboutSession): object => ({
  id: next('report'),
  turn: dice.pick([null, ...turns]),
  kind: dice.pick(['done', 'blocked', 'question']),
  needs: dice.pick(['none', 'manager', 'operator']),
  code: dice.pick([null, null, 'compacted']),
  status: next('What it says '),
});

type Body = (about: AboutSession) => object;

// What the box writes about sessions. By its type this names every kind there is, so a new one has to be
// put in here, and in the test that asks which of them change a row.
const bodies: Record<EntryKind, Body> = {
  'session.created': ({ next }) => ({
    agent: 'an-agent',
    title: next('title'),
    reportsTo: 'director',
    message: { text: 'Hello' },
  }),
  'session.owner': ({ box, next }) => ({
    box,
    how: 'taken',
    position: { log: `${box}.${next('old')}`, seq: 1 },
  }),
  'session.state': state,
  'session.mark': mark,
  'session.deleted': ({ dice }) => ({ deleted: dice.below(3) > 0 }),
  queue: ({ dice, next }) => ({
    id: dice.pick([next('message'), 'message', 'another']),
    from: 'operator',
    mode: 'queue',
    status: dice.pick(['waiting', 'held', 'given']),
    message: { text: 'Do this' },
  }),
  'msg.user': ({ dice, next }) => ({
    id: next('message'),
    from: 'operator',
    turn: dice.pick(turns),
    text: 'Do this',
  }),
  'msg.agent': ({ dice, next }) => ({
    turn: dice.pick(turns),
    text: `${next('Shall I do number')}?`,
  }),
  'msg.file': ({ dice, next }) => ({
    id: next('file'),
    turn: dice.pick(turns),
    name: 'a.txt',
    size: 1,
  }),
  'turn.ended': ({ dice }) => ({ turn: dice.pick(turns), how: 'finished', read: [] }),
  choices: ({ dice }) => ({ turn: dice.pick(turns), options: ['Yes', 'No'] }),
  note: () => ({ text: 'A note' }),
  visual: () => ({ page: '<p>', text: 'A page' }),
  report,
  notes: ({ next }) => ({ text: next('What it knows ') }),
  setting: ({ dice }) => ({ name: 'send', value: dice.pick(['queue', 'steer']) }),
  'box.info': () => ({ version: '3.0.0', features: [] }),
  'box.update': () => ({ state: 'newest' }),
  'push.key': () => ({ public: 'x', private: 'y' }),
  'push.target': () => ({ app: app.slice(4), target: null }),
  command: ({ session, next }) => ({
    id: next('command'),
    to: session,
    name: 'session.send',
    args: {},
    by: app,
    until: 1e12,
  }),
  'command.result': ({ next }) => ({ id: next('command'), state: 'done' }),
  account: () => ({ id: 'one', name: 'one', type: 'api' }),
  'account.state': () => ({ account: 'one', signedIn: true, readAt: 1 }),
  'account.using': () => ({ account: 'one' }),
};

const ofNetwork = new Set<EntryKind>([
  'setting',
  'box.info',
  'box.update',
  'push.key',
  'push.target',
  'command',
  'command.result',
  'account',
  'account.state',
  'account.using',
]);
const withoutTerm = new Set<EntryKind>(['session.created', 'session.mark', 'session.deleted']);

const draft = (kind: EntryKind, about: AboutSession): Draft => ({
  kind,
  ...(!ofNetwork.has(kind) && { session: about.session }),
  ...(!ofNetwork.has(kind) && !withoutTerm.has(kind) && { term: about.term }),
  body: bodies[kind](about),
});

const names = (): AboutSession['next'] => {
  let count = 0;
  return (name) => `${name}${(count += 1)}`;
};

export const entryOfEach = { kinds: Object.keys(bodies) as EntryKind[], draft, names };

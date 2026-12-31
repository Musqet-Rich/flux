import type { QueueItem, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { noDetails } from '../../test/no-details.ts';
import { messageEntries } from '../commands/message-entries.ts';
import type { Draft, LogStore } from '../log/log-store.ts';
import { clearEntries } from './clear-entries.ts';
import type { SessionLog } from './session-log.ts';
import { Turn } from './turn.ts';
import { turnEntries } from './turn-entries.ts';
import { worktreeEntries } from './worktree-entries.ts';

// What Flux tells an agent that is not about its own work, such as what became of a pull request, is
// a message like that of a person. Nothing that ends or replaces "carry on" may take it out.

const WAKE = '00000000-0000-4000-8000-00000000000a';
const NEW = '00000000-0000-4000-8000-00000000000b';
const text = 'The checks are done.';
const asks = { compact: null, worktree: { repo: { remote: 'example.invalid/team/web' } } };

const wake = (status: QueueItem['status'] = 'waiting'): QueueItem => ({
  id: WAKE,
  from: 'flux',
  what: 'pull_request',
  mode: 'queue',
  status,
  message: { text },
});

const logOf = (state: Partial<SessionState>, ...queue: readonly QueueItem[]): SessionLog => {
  const log = {
    session: 'a session',
    now: () => 1000,
    state: () => state,
    queue: () => queue,
    isManaged: () => false,
    isOurs: () => false,
    waiting: () => queue.filter(({ status }) => status === 'waiting'),
    entry: (kind: string, body: object) => ({ kind, body }),
    change: (body: object) => ({ kind: 'session.state', body }),
  };
  return log as unknown as SessionLog;
};
const parts = {
  log: {} as LogStore,
  notes: { path: () => '', begin: () => {}, read: (): string | undefined => undefined },
};
const turn = (): Turn =>
  new Turn(
    'a session',
    { id: 'a turn', openedBy: 'message' },
    { live: () => {}, details: noDetails },
  );
const over = (how: 'out' | 'finished'): SessionState['turn'] => ({
  id: 'a turn',
  openedBy: 'message',
  how,
  ended: 1000,
});
const inQueue = (drafts: readonly Draft[]): unknown[] =>
  drafts.filter(({ kind }) => kind === 'queue').map(({ body }) => body);
const send = (log: SessionLog, by = 'app:one', hasFiles = true): readonly Draft[] =>
  messageEntries(
    log,
    { id: 'mine', by, newId: () => NEW, hasFiles },
    { message: { text: 'x' }, mode: 'queue' },
  );

test('a message in place of "carry on" leaves it', () => {
  const log = logOf({ turn: over('out') }, wake());
  expect(inQueue(send(log))).toEqual([expect.objectContaining({ id: 'mine' })]);
});

test('only a person takes the place of "carry on", and an order goes behind it', () => {
  const log = logOf({ turn: over('out') }, { ...wake(), what: 'carry_on' });
  expect(inQueue(send(log))).toEqual([
    expect.objectContaining({ id: WAKE, status: 'removed' }),
    expect.objectContaining({ id: 'mine', from: 'operator' }),
  ]);
  expect(inQueue(send(log, 'session:a-lead'))).toEqual([
    expect.objectContaining({ id: 'mine', from: 'session:a-lead', status: 'waiting' }),
  ]);
});

test('with a worktree that was given up it goes into the turn that says so', () => {
  const log = logOf({ why: 'worktree_failed', turn: over('finished'), afterTurn: asks }, wake());
  const sent = inQueue(send(log, 'session:a-lead'));
  expect(sent).toEqual([
    expect.objectContaining({ id: NEW, what: 'worktree', message: { text: expect.any(String) } }),
    { ...wake(), mode: 'steer' },
    // An order that comes after it is not the first, so it keeps its own mode.
    expect.objectContaining({ id: 'mine', mode: 'queue' }),
  ]);
  expect(JSON.stringify(sent[0])).not.toContain(text);
});

test('but a message of the operator goes into that turn before it', () => {
  const log = logOf({ why: 'worktree_failed', turn: over('finished'), afterTurn: asks }, wake());
  expect(inQueue(send(log))).toEqual([
    expect.objectContaining({ id: NEW, what: 'worktree' }),
    expect.objectContaining({ id: 'mine', mode: 'steer' }),
  ]);
});

test.each([
  ['it goes in front of one that has yet to get its files', [wake()], WAKE, 'queue'],
  ['one alone goes into that turn, also without its files', [], 'mine', 'steer'],
])('and %s', (_, others, first, mode) => {
  const failed = { why: 'worktree_failed', turn: over('finished'), afterTurn: asks } as const;
  const sent = inQueue(send(logOf(failed, ...others), 'app:one', false));
  expect(sent[1]).toMatchObject({ id: first, mode: 'steer' });
  expect(sent.at(-1)).toMatchObject({ id: 'mine', mode });
});

test('a new folder leaves it, and the agent hears of the folder with it', () => {
  const log = logOf({ turn: over('finished') }, wake());
  const made = { folder: '/a', repo: asks.worktree.repo, branch: 'topic', text: 'It is made.' };
  expect(inQueue(worktreeEntries.made(log, made, NEW))).toEqual([
    expect.objectContaining({ id: NEW, what: 'worktree', status: 'waiting' }),
  ]);
});

test('once the context is cleared, a held one is what the session waits with', () => {
  const log = logOf({ run: 'needs_you', why: 'cut' }, wake('held'));
  expect(
    clearEntries(parts, log, {
      id: 'new',
      after: 'last',
    }).at(-1)?.body,
  ).toMatchObject({
    run: 'needs_you',
    why: 'held',
  });
});

const mine: QueueItem = { ...wake(), id: 'mine', from: 'operator' };
const goesNext = 'What waits here goes next';

test.each([
  ['goes behind the work that was cut', [wake()], false, [NEW], 0],
  ['goes next, and the chat says so, if that was tried often enough', [wake()], true, [], 1],
  ['is not needed where work of ours waits', [{ ...wake(), what: 'worktree' }], false, [], 0],
  [
    'goes behind the operator, whose message goes in place of that work',
    [mine, wake()],
    false,
    [],
    1,
  ],
])('at the end of a turn that ran out it %s', (_, waiting, isSpent, added, said) => {
  const log = logOf({}, ...waiting);
  const ended = {
    kind: 'turn-ended',
    how: 'out',
    why: 'limit',
    reason: 'used up',
    answered: [],
    usage: [],
  } as const;
  const more = { read: [], account: null, carryOn: NEW, waiting, report: 'made-up' };
  const end = { ...more, isSpent, isStopping: false, goesOn: false };
  const drafts = turnEntries.end(log, turn(), ended, end);
  expect(inQueue(drafts)).toMatchObject(added.map((id) => ({ id })));
  const notes = drafts.filter(({ body }) => JSON.stringify(body).includes(goesNext));
  expect(notes).toHaveLength(said);
});

const cut = { account: null, history: undefined, hold: false };

test('a Stop before it was read holds it', () => {
  const item = { ...wake('given'), message: null };
  const given = [{ item, message: { text }, sent: false, saidRead: false }];
  expect(inQueue(turnEntries.cut(logOf({}), turn(), { ...cut, how: 'stopped', given }))).toEqual([
    { ...wake('held'), mode: 'steer', turn: null, reports: null, orders: null },
  ]);
});

test('"carry on" after a crash goes beside it, and not in its place', () => {
  const ending = { ...cut, how: 'cut', given: [], carryOn: NEW } as const;
  expect(inQueue(turnEntries.cut(logOf({}, wake()), turn(), ending))).toEqual([
    expect.objectContaining({ id: NEW, what: 'carry_on' }),
  ]);
});

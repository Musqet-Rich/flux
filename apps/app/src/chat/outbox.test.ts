import type { CommandArgs, CommandName, QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeEntries, said } from '../../test/made-entries.ts';
import { idOf } from '../../test/made-row.ts';
import type { CommandState, ListedCommand } from '../connection/commander.ts';
import { lostElsewhere } from './lost-elsewhere.ts';
import type { Outbox } from './outbox.ts';
import { outbox } from './outbox.ts';

const session = idOf('one');

const listed = <K extends CommandName>(
  id: string,
  name: K,
  args: CommandArgs[K],
  state: CommandState,
): ListedCommand => ({ id, name, to: session, args, made: 1, ends: 100, state });

const message = (id: string, state: CommandState): ListedCommand =>
  listed(id, 'session.send', { message: { text: `text of ${id}` }, mode: 'steer' }, state);

const nothing = { entries: [], queue: [] };
const look = (
  all: ListedCommand[],
  isUp = true,
  view: Parameters<typeof outbox>[2] = nothing,
): Outbox => outbox(all, { session, isUp, now: 50 }, view);

test('says of each message on its way how it stands, and lets it be withdrawn until it is read', () => {
  const { sends } = look([
    message('a', { state: 'sending' }),
    message('b', { state: 'accepted' }),
    message('c', { state: 'started' }),
  ]);
  expect(sends.map(({ note, state, canWithdraw }) => [note, state, canWithdraw])).toEqual([
    ['Sending', 'open', true],
    ['Waits for its box', 'open', true],
    ['Being read', 'open', false],
  ]);
  expect(look([message('a', { state: 'sending' })], false).sends[0]?.note).toBe(
    'Waits for a connection',
  );
});

test('a message that failed, was refused or got no answer stays and says so', () => {
  const { sends } = look([
    message('a', { state: 'failed', code: 'interrupted' }),
    message('b', { state: 'refused', code: 'from_later' }),
    message('c', { state: 'no_answer' }),
  ]);
  expect(sends.map(({ text, note, state }) => [text, note, state])).toEqual([
    ['text of a', 'Not sent: Flux stopped part-way.', 'lost'],
    ['text of b', 'Not sent: from_later.', 'lost'],
    ['text of c', 'No answer in time. It may have arrived.', 'lost'],
  ]);
  expect(sends.some(({ canWithdraw }) => canWithdraw)).toBe(false);
});

test('a message that is in the chat or the queue already is not there twice', () => {
  const queue: QueueItem[] = [{ id: 'b', from: 'operator', mode: 'queue', status: 'waiting' }];
  const all = ['a', 'b', 'c'].map((id) => message(id, { state: 'accepted' }));
  const { sends } = look(all, true, { entries: madeEntries(said('a')), queue });
  expect(sends.map(({ id }) => id)).toEqual(['c']);
});

test('one that is being withdrawn is not withdrawn twice', () => {
  const all = [
    message('a', { state: 'accepted' }),
    listed('x', 'cancel', { command: 'a' }, { state: 'sending' }),
  ];
  expect(look(all).sends).toMatchObject([{ note: 'Being withdrawn', canWithdraw: false }]);
});

test('knows what was asked of a turn and of the queue, until that has failed', () => {
  const all = (state: CommandState): ListedCommand[] => [
    listed('s', 'session.stop', { turn: 't1' }, state),
    listed('n', 'queue.now', { message: 'm1' }, state),
    listed('r', 'queue.remove', { message: 'm2' }, state),
  ];
  const open = look(all({ state: 'started' }));
  expect([open.isStopping('t1'), open.isStopping('t2')]).toEqual([true, false]);
  expect(['m1', 'm2', 'm3'].map((id) => open.isAsked(id))).toEqual([true, true, false]);
  expect(open.failures).toEqual([]);

  const lost = look(all({ state: 'refused', code: 'not_possible' }));
  expect(lost.isStopping('t1')).toBe(false);
  expect(lost.failures.map(({ text }) => text)).toEqual([
    'It was not stopped: it is not possible any more.',
    'The message was not sent now: it is not possible any more.',
    'The message was not removed: it is not possible any more.',
  ]);
  const late = [listed('m', 'session.clear', {}, { state: 'no_answer' })];
  expect(look(late).failures.map(({ text }) => text)).toEqual([
    'Something you asked for was not done: no answer in time.',
  ]);
});

test('leaves out what was asked of another session', () => {
  const other = { ...message('a', { state: 'failed', code: 'x' }), to: idOf('two') };
  expect(look([other])).toMatchObject({ sends: [], failures: [] });
});

test('what did not work elsewhere is told outside its session, also of one that is gone', () => {
  const failed: CommandState = { state: 'failed', code: 'interrupted' };
  const all = [
    message('a', failed),
    message('b', { state: 'sending' }),
    listed('s', 'session.stop', { turn: 't1' }, failed),
  ];
  const note = 'Not sent: Flux stopped part-way.';
  expect(lostElsewhere(all, [{ session, title: 'One' }], idOf('two'), 50)).toEqual([
    { id: 'a', session, title: 'One', text: 'text of a', note },
    {
      id: 's',
      session,
      title: 'One',
      text: undefined,
      note: 'It was not stopped: Flux stopped part-way.',
    },
  ]);
  expect(lostElsewhere(all, [], idOf('two'), 50)[0]).toMatchObject({ title: undefined, note });
  // The chat on screen says it itself.
  expect(lostElsewhere(all, [], session, 50)).toEqual([]);
});

test('one that started and whose box never came back can be let go once its time is over', () => {
  const all = [message('a', { state: 'started' })];
  const at = (now: number): unknown => outbox(all, { session, isUp: true, now }, nothing).sends;
  expect(at(99)).toMatchObject([{ state: 'open', note: 'Being read' }]);
  const note = 'No answer in time. It may have arrived.';
  expect(at(100)).toMatchObject([{ state: 'lost', note }]);
  expect(lostElsewhere(all, [], idOf('two'), 99)).toEqual([]);
  expect(lostElsewhere(all, [], idOf('two'), 100)).toMatchObject([{ id: 'a', note }]);
});

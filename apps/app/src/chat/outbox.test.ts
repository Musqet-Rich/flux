import type { CommandArgs, CommandName } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf } from '../../test/made-row.ts';
import type { CommandState, ListedCommand } from '../connection/commander.ts';
import type { DeliveriesView } from './deliveries.ts';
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

const nobody: ReadonlySet<string> = new Set();
const nothing: DeliveriesView = { sent: [], arrived: nobody, late: nobody };
const at = (now: number): { now: number; arrived: ReadonlySet<string> } => ({
  now,
  arrived: nobody,
});

const look = (all: ListedCommand[], isUp = true, more: Partial<DeliveriesView> = {}): Outbox =>
  outbox(all, { session, isUp, now: 50 }, { ...nothing, ...more });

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
    ['text of b', 'Not sent: for a reason this app does not know.', 'lost'],
    ['text of c', 'No answer in time. It may have arrived.', 'lost'],
  ]);
  expect(sends.some(({ canWithdraw }) => canWithdraw)).toBe(false);
});

test('a message that has arrived is not there twice, nor called lost elsewhere', () => {
  const arrived = new Set(['a']);
  const all = ['a', 'b'].map((id) => message(id, { state: 'no_answer' }));
  expect(look(all, true, { arrived }).sends.map(({ id }) => id)).toEqual(['b']);
  const lost = lostElsewhere(all, [], idOf('two'), { now: 50, arrived });
  expect(lost.map(({ id }) => id)).toEqual(['b']);
});

test('one that a box has taken is said to be sent, in the order they were written', () => {
  const sent = [{ ...message('b', { state: 'done' }), made: 2 }];
  const all = [
    message('a', { state: 'sending' }),
    { ...message('c', { state: 'sending' }), made: 3 },
  ];
  const { sends } = look(all, true, { sent });
  expect(sends.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  expect(sends[1]).toMatchObject({ note: 'Sent', state: 'open', canWithdraw: false });
  expect(look(all, true, { sent, late: new Set(['b']) }).sends[1]?.note).toBe(
    'It was too late to withdraw this.',
  );
});

test('says in words why a message was not sent, and never with a code', () => {
  const refused = (code: string): unknown =>
    look([message('a', { state: 'refused', code })]).sends[0]?.note;
  expect(refused('failed')).toBe('Not sent: the disk of this box is full.');
  expect(refused('away')).toBe('Not sent: its box could not be reached.');
  expect(refused('bad_request')).toBe('Not sent: its box did not understand it.');
  expect(refused('not_found')).toBe('Not sent: its box does not have it.');
  // A command that was tried and failed says nothing about a disk.
  expect(look([message('a', { state: 'failed', code: 'failed' })]).sends[0]?.note).toBe(
    'Not sent: its box had a fault.',
  );
});

test('one that is too long with what goes beside it says so, sent or changed', () => {
  const state: CommandState = { state: 'refused', code: 'too_big' };
  expect(look([message('a', state)]).sends[0]?.note).toBe('Not sent: it is too long.');
  const edit = listed('e', 'queue.edit', { message: 'm', edited: { text: 'x' } }, state);
  expect(look([edit]).failures.map(({ text }) => text)).toEqual([
    'The message was not changed: it is too long.',
  ]);
});

test('a box that is too old for a message with a quote is said to be, wherever that is said', () => {
  const state = { state: 'refused', code: 'unsupported' } as const;
  const reply = { entry: { log: 'box-box-box-box-box-01.run1', seq: 7 } };
  const quoting = listed(
    'a',
    'session.send',
    { message: { text: 'x', reply }, mode: 'steer' },
    state,
  );
  const note = 'Not sent: its box is too old for quotes.';
  expect(look([quoting]).sends[0]?.note).toBe(note);
  expect(lostElsewhere([quoting], [], idOf('two'), at(50))).toMatchObject([{ note }]);
  expect(look([message('b', state)]).sends[0]?.note).toBe('Not sent: its box is too old for this.');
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
    listed('e', 'queue.edit', { message: 'm3', edited: { text: 'x' } }, state),
  ];
  const open = look(all({ state: 'started' }));
  expect([open.isStopping('t1'), open.isStopping('t2')]).toEqual([true, false]);
  expect(['m1', 'm2', 'm3', 'm4'].map((id) => open.asked(id))).toEqual([
    'Send now is on its way.',
    'Remove is on its way.',
    'Your change is on its way.',
    undefined,
  ]);
  expect(open.failures).toEqual([]);

  const lost = look(all({ state: 'refused', code: 'not_possible' }));
  expect(lost.isStopping('t1')).toBe(false);
  expect(lost.failures.map(({ text }) => text)).toEqual([
    'It was not stopped: it is not possible any more.',
    'The message was not sent now: the agent has it already, or it was removed.',
    'The message was not removed: the agent has it already, or it was removed.',
    'The message was not changed: the agent has it already, or it was removed.',
  ]);
  const unknown = all({ state: 'no_answer' }).filter(({ name }) => name === 'queue.edit');
  expect(look(unknown).failures.map(({ text }) => text)).toEqual([
    'The message was not changed, as far as is known: no answer in time.',
  ]);
  const late = [
    listed('m', 'session.move', { box: idOf('two'), now: false }, { state: 'no_answer' }),
    listed('c', 'session.clear', {}, { state: 'no_answer' }),
  ];
  expect(look(late).failures.map(({ text }) => text)).toEqual([
    'Something you asked for was not done: no answer in time.',
    'The context was not cleared: no answer in time.',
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
  expect(lostElsewhere(all, [{ session, title: 'One' }], idOf('two'), at(50))).toEqual([
    { id: 'a', session, title: 'One', text: 'text of a', note },
    {
      id: 's',
      session,
      title: 'One',
      text: undefined,
      note: 'It was not stopped: Flux stopped part-way.',
    },
  ]);
  expect(lostElsewhere(all, [], idOf('two'), at(50))[0]).toMatchObject({ title: undefined, note });
  // The chat on screen says it itself.
  expect(lostElsewhere(all, [], session, at(50))).toEqual([]);
});

test('one that started and whose box never came back can be let go once its time is over', () => {
  const all = [message('a', { state: 'started' })];
  const sends = (now: number): unknown => outbox(all, { session, isUp: true, now }, nothing).sends;
  expect(sends(99)).toMatchObject([{ state: 'open', note: 'Being read' }]);
  const note = 'No answer in time. It may have arrived.';
  expect(sends(100)).toMatchObject([{ state: 'lost', note }]);
  expect(lostElsewhere(all, [], idOf('two'), at(99))).toEqual([]);
  expect(lostElsewhere(all, [], idOf('two'), at(100))).toMatchObject([{ id: 'a', note }]);
});

const askedNow = (state: CommandState, isUp: boolean): unknown =>
  look([listed('n', 'queue.now', { message: 'm1' }, state)], isUp).asked('m1');

test('says what holds up something that was asked of a queued message', () => {
  expect(askedNow({ state: 'sending' }, false)).toBe('Send now waits for a connection.');
  expect(askedNow({ state: 'accepted' }, true)).toBe('Send now waits for its box.');
});

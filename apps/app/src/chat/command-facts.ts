import type { CommandArgs } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { CommandState, ListedCommand } from '../connection/commander.ts';
import { reasonOf } from './reason-of.ts';

// A box that cannot take a command at all has no room to write it down.
const why = ({ state, code }: { state: 'refused' | 'failed'; code: string }): string =>
  state === 'refused' && code === 'failed' ? 'the disk of this box is full' : reasonOf(code);

// One that started and has no result though its time is over: its box may never come back.
const asOf = (now: number, one: ListedCommand): ListedCommand =>
  one.state.state === 'started' && now >= one.ends
    ? { ...one, state: { state: 'no_answer' } }
    : one;

const isLost = ({ state }: CommandState): boolean =>
  state === 'failed' || state === 'refused' || state === 'no_answer';

// `hasQuote`: it answers another message, and that is all that a box can be too old for in one.
const sendNote = (state: CommandState, isUp: boolean, hasQuote: boolean): string => {
  switch (state.state) {
    case 'sending':
      return isUp ? 'Sending' : 'Waits for a connection';
    case 'accepted':
      return 'Waits for its box';
    case 'started':
      return 'Being read';
    case 'done':
      return 'Sent';
    case 'no_answer':
      return 'No answer in time. It may have arrived.';
    case 'refused':
    case 'failed':
      return hasQuote && state.code === 'unsupported'
        ? 'Not sent: its box is too old for quotes.'
        : `Not sent: ${why(state)}.`;
    default:
      return state satisfies never;
  }
};

const undone: Readonly<Partial<Record<ListedCommand['name'], string>>> = {
  'session.stop': 'It was not stopped',
  'task.stop': 'What runs in the background was not stopped',
  'worktree.remove': 'The worktree was not removed',
  'queue.now': 'The message was not sent now',
  'queue.edit': 'The message was not changed',
  'queue.remove': 'The message was not removed',
  'session.model': 'The model or effort was not changed',
  'session.compact': 'The context was not compacted',
  'session.clear': 'The context was not cleared',
  // A message, or a change of one.
  cancel: 'It was not withdrawn',
  'session.continue': 'It did not go on',
};

// The words for `not_possible`, where the box says no more than that and there is more to say.
const notPossible: Readonly<Partial<Record<ListedCommand['name'], string>>> = {
  // What is not running any more is all that its box cannot stop.
  'task.stop': 'What ran in the background had ended already, so there was nothing to stop.',
  'session.compact':
    'Nothing was changed about compacting: it is being done already, or there is nothing to compact.',
  'session.clear':
    'The context was not cleared: something of this session still runs, or there is nothing to clear.',
};

const failureText = ({ name, state }: ListedCommand): string => {
  const known = notPossible[name];
  if (known !== undefined && state.state === 'refused' && state.code === 'not_possible') {
    return known;
  }
  const what = undone[name] ?? 'Something you asked for was not done';
  // The box says only that it does not wait any more.
  if (state.state === 'refused' && state.code === 'not_possible' && name.startsWith('queue.'))
    return `${what}: the agent has it already, or it was removed.`;
  // Its box says what it was to whoever asks to remove it again.
  if (name === 'worktree.remove' && 'code' in state && state.code === 'not_possible') {
    return `${what}: something stood in the way.`;
  }
  if (state.state === 'refused' || state.state === 'failed') return `${what}: ${why(state)}.`;
  // It may have been done, with the answer lost.
  if (name === 'task.stop' || name === 'worktree.remove' || name.startsWith('queue.')) {
    return `${what}, as far as is known: no answer in time.`;
  }
  return `${what}: no answer in time.`;
};

type Args<K extends ListedCommand['name']> = CommandArgs[K];

const argsOf = <K extends ListedCommand['name']>(
  command: ListedCommand,
  name: K,
): Args<K> | undefined =>
  command.name === name && commands.understands(name, command.args) ? command.args : undefined;

const tooLate = 'It was too late to withdraw this.';

// How a command stands, in words, and what it asked for.
export const commandFacts = { tooLate, asOf, isLost, sendNote, failureText, argsOf };

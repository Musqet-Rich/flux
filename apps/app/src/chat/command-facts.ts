import type { CommandArgs } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { CommandState, ListedCommand } from '../connection/commander.ts';

const reasons: ReadonlyMap<string, string> = new Map([
  ['unsupported', 'its box is too old for this'],
  ['expired', 'its box was away for too long'],
  ['not_allowed', 'it is not allowed'],
  ['not_possible', 'it is not possible any more'],
  ['interrupted', 'Flux stopped part-way'],
  ['closed', 'the connection was closed'],
  ['too_big', 'it is too long'],
]);

const why = (code: string): string => reasons.get(code) ?? code;

// One that started and has no result though its time is over: its box may never come back.
const asOf = (now: number, one: ListedCommand): ListedCommand =>
  one.state.state === 'started' && now >= one.ends
    ? { ...one, state: { state: 'no_answer' } }
    : one;

const isLost = ({ state }: CommandState): boolean =>
  state === 'failed' || state === 'refused' || state === 'no_answer';

const sendNote = (state: CommandState, isUp: boolean): string => {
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
      return `Not sent: ${why(state.code)}.`;
    default:
      return state satisfies never;
  }
};

const undone: Readonly<Partial<Record<ListedCommand['name'], string>>> = {
  'session.stop': 'It was not stopped',
  'queue.now': 'The message was not sent now',
  'queue.remove': 'The message was not removed',
  cancel: 'The message was not withdrawn',
};

const failureText = ({ name, state }: ListedCommand): string => {
  const what = undone[name] ?? 'Something you asked for was not done';
  if (state.state === 'refused' || state.state === 'failed') return `${what}: ${why(state.code)}.`;
  return `${what}: no answer in time.`;
};

type Args<K extends ListedCommand['name']> = CommandArgs[K];

const argsOf = <K extends ListedCommand['name']>(
  command: ListedCommand,
  name: K,
): Args<K> | undefined =>
  command.name === name && commands.understands(name, command.args) ? command.args : undefined;

// How a command stands, in words, and what it asked for.
export const commandFacts = { asOf, isLost, sendNote, failureText, argsOf };

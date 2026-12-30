import { commandFacts } from '../chat/command-facts.ts';
import type { ListedCommand } from '../connection/commander.ts';
import type { Where } from './wait-text.ts';
import { waitText } from './wait-text.ts';

export interface TaskStop {
  // How the last press stands. Missing if nobody has asked for a stop, or it is done.
  text: string | undefined;
  isBad: boolean;
  // It is asked for, and another press adds nothing.
  isAsked: boolean;
}

const { argsOf, asOf, isLost, failureText } = commandFacts;

const words = { is: 'It is stopped', being: 'Being stopped.' };

// What became of a stop of something that an agent left running.
export const taskStop = (
  all: readonly ListedCommand[],
  { session, task }: { session: string; task: string },
  where: Where,
): TaskStop => {
  const last = all.findLast((one) => one.to === session && argsOf(one, 'task.stop')?.task === task);
  if (last === undefined) return { text: undefined, isBad: false, isAsked: false };
  const one = asOf(where.now, last);
  const isBad = isLost(one.state);
  return { text: isBad ? failureText(one) : waitText(one, where, words), isBad, isAsked: !isBad };
};

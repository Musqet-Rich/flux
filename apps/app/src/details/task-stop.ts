import { commandFacts } from '../chat/command-facts.ts';
import type { ListedCommand } from '../connection/commander.ts';

export interface TaskStop {
  // How the last press stands. Missing if nobody has asked for a stop, or it is done.
  text: string | undefined;
  isBad: boolean;
  // It is asked for, and another press adds nothing.
  isAsked: boolean;
}

interface Where {
  isUp: boolean;
  // Missing while it is not known.
  isAwake: boolean | undefined;
  now: number;
}

const { argsOf, asOf, isLost, failureText } = commandFacts;

const waitText = ({ state }: ListedCommand, { isUp, isAwake }: Where): string => {
  if (state.state === 'sending' && !isUp) {
    return 'There is no connection. Keep this page open: it is stopped once there is one.';
  }
  return isAwake === false ? 'It is stopped when its box wakes.' : 'Being stopped.';
};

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
  return { text: isBad ? failureText(one) : waitText(one, where), isBad, isAsked: !isBad };
};

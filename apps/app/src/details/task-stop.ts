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

// A stop does not wait for long, or it would end something hours after anybody wanted that.
const waitText = ({ state, made, ends }: ListedCommand, { isUp, isAwake, now }: Where): string => {
  // The clock that is shown by may be a little behind.
  const left = Math.max(1, Math.ceil((ends - Math.max(now, made)) / 60_000));
  const within = `within ${String(left)} ${left === 1 ? 'minute' : 'minutes'}`;
  if (state.state === 'sending' && !isUp) {
    return `There is no connection. Keep this page open: it is stopped if there is one ${within}.`;
  }
  return isAwake === false ? `It is stopped if its box wakes ${within}.` : 'Being stopped.';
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

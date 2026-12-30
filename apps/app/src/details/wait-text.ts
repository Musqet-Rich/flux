import type { ListedCommand } from '../connection/commander.ts';

export interface Where {
  isUp: boolean;
  // Missing while it is not known.
  isAwake: boolean | undefined;
  now: number;
}

// How a command stands that is not done yet. It does not wait for long, or it would do something
// hours after anybody wanted that. `is`: such as "It is stopped". `being`: "Being stopped."
export const waitText = (
  { state, made, ends }: ListedCommand,
  { isUp, isAwake, now }: Where,
  { is, being }: { is: string; being: string },
): string => {
  // The clock that is shown by may be a little behind.
  const left = Math.max(1, Math.ceil((ends - Math.max(now, made)) / 60_000));
  const within = `within ${String(left)} ${left === 1 ? 'minute' : 'minutes'}`;
  if (state.state === 'sending' && !isUp) {
    const what = is.replace(/^It/u, 'it');
    return `There is no connection. Keep this page open: ${what} if there is one ${within}.`;
  }
  return isAwake === false ? `${is} if its box wakes ${within}.` : being;
};

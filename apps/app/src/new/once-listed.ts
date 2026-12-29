import type { Connection } from '../connection/connection.ts';

// The answer comes a moment before the session is in the list. It is there all the same if the list
// never says so: another device may have removed it by then.
const patience = 5000;

// Calls `then` once, when the list has the session or has had the time to. At once if nobody knows
// which session it is.
export const onceListed = (
  { sessions }: Pick<Connection, 'sessions'>,
  id: string | undefined,
  then: () => void,
): void => {
  const isListed = (): boolean => sessions.now().sessions.some(({ session }) => session === id);
  if (id === undefined || isListed()) {
    then();
    return;
  }
  const end = (): void => {
    clearTimeout(timer);
    unwatch();
    then();
  };
  const timer = setTimeout(end, patience);
  const unwatch = sessions.watch(() => {
    if (isListed()) end();
  });
};

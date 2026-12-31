import { leftOpen } from './left-open.ts';
import type { SessionLog } from './session-log.ts';

// Whether the fluxd before left anything open in a session (`leftOpen`).
export const isLeftOpen = (log: SessionLog): boolean => {
  const { turn, given } = leftOpen(log);
  return turn !== undefined || given.length > 0;
};

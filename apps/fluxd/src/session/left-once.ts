import { isLeftOpen } from './is-left-open.ts';
import type { SessionLog } from './session-log.ts';

export type IsLeft = (log: SessionLog) => boolean;

// The same as `isLeftOpen`, and of each session the log is read only once. For a start, where two ask it of
// every session that ever was, and nothing is written of one before both have.
export const leftOnce = (): IsLeft => {
  const known = new Map<string, boolean>();
  return (log) => {
    const is = known.get(log.session) ?? isLeftOpen(log);
    known.set(log.session, is);
    return is;
  };
};

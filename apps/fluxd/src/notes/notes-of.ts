import type { LogStore } from '../log/log-store.ts';

// The notes of a manager, or of one that was, as the log has them: the only place that anybody takes
// them from. Nothing if there are none, or nothing stands in them.
export const notesOf = (log: Pick<LogStore, 'values'>, session: string): string | undefined => {
  const text = log.values('notes', session)[0]?.body.text;
  return text === undefined || text.trim() === '' ? undefined : text;
};

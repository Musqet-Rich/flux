import type { FrameError, Requests, SentFile, SentRow } from '@flux/protocol';

import { inParts } from './in-parts.ts';
import type { ReadsFrom } from './reading.ts';
import { refusal as no } from './refusal.ts';

const rowOf = ({ id, name, size, note }: SentFile, time: number): SentRow => ({
  id,
  name,
  size,
  note: note ?? undefined,
  time,
});

// What the agent of a session has given the person, the newest first. As the log says it, so any box
// that holds the log can answer, wherever the folder is.
export const sentFiles = (
  { store }: Pick<ReadsFrom, 'store'>,
  session: string,
): { parts: Requests['files.sent']['result'][] } | { error: FrameError } => {
  if (store.values('session.created', session).length === 0) {
    return no('not_found', 'there is no such session');
  }
  const files = store.values('msg.file', session).toSorted((a, b) => b.stamp - a.stamp);
  const rows = files.map(({ body, time }) => rowOf(body, time));
  return { parts: inParts(rows).map((part) => ({ files: part })) };
};

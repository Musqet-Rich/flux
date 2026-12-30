import type { FrameError, KnownEntry, Requests, SentRow } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { inParts } from './in-parts.ts';
import type { ReadsFrom } from './reading.ts';
import { refusal as no } from './refusal.ts';

const rowOf = ({ log, body, time }: Extract<KnownEntry, { kind: 'msg.file' }>): SentRow => {
  const { id, name, size, note, path, version } = body;
  const file = { id, name, size, note: note ?? undefined, time };
  // Of the box that wrote it, as the session may be on another one by now.
  const place = { box: ids.boxOf(log), path: path ?? undefined, version: version ?? undefined };
  return typeof path === 'string' ? { ...file, ...place } : file;
};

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
  return { parts: inParts(files.map((one) => rowOf(one))).map((part) => ({ files: part })) };
};

import type { KnownEntry, Place } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

export type MessageEntry = Extract<KnownEntry, { kind: 'msg.agent' | 'msg.user' }>;

// The message at this place, if it is one of this session and counts. Nothing for an entry of any other
// kind, whatever it says, and for one of another session.
export const messageAt = (
  { sql }: LogFile,
  session: string,
  { log, seq }: Place,
): MessageEntry | undefined => {
  const row = sql(
    `SELECT log, seq, text FROM d_facts AS f JOIN entries USING (log, seq)
     WHERE f.log = ? AND f.seq = ? AND f.session = ? AND counts = 1`,
  ).get(log, seq, session);
  const one = row && stored.sound(row);
  return one && entryKinds.understands(one) && (one.kind === 'msg.agent' || one.kind === 'msg.user')
    ? one
    : undefined;
};

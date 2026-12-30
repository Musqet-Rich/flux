import type { Entry, KnownEntry } from '@flux/protocol';

import { byFew } from './by-few.ts';
import type { LogFile } from './log-file.ts';
import type { Steps } from './steps.ts';

// Whether each is shown in the chat, by which the index goes.
const isChat = { queue: 0, report: 0, 'msg.user': 1 } as const;

export type NewestKind = keyof typeof isChat;
export type Older = Pick<Entry, 'log' | 'seq' | 'stamp' | 'term'>;
type OfKind<K extends NewestKind> = Extract<KnownEntry, { kind: K }>;

const isOf =
  <K extends NewestKind>(kind: K) =>
  (one: KnownEntry): one is OfKind<K> =>
    one.kind === kind;

export interface Asked<K extends NewestKind> {
  readonly kind: K;
  readonly session: string;
  readonly before?: Older | undefined;
}

const text = `
  SELECT log, seq, text FROM d_facts AS f JOIN entries USING (log, seq)
  WHERE f.session = ?1 AND f.chat = ?2 AND f.kind = ?3 AND f.counts = 1
  AND (?4 IS NULL OR (f.term, f.stamp, f.log, f.seq) < (?5, ?6, ?4, ?7)) AND (f.key IS NULL OR EXISTS (
    SELECT 1 FROM d_in_force AS v WHERE v.key = f.key AND v.log = f.log AND v.seq = f.seq
  ))
  ORDER BY f.term DESC, f.stamp DESC, f.log DESC, f.seq DESC LIMIT ?8 OFFSET ?9`;

// Those of a session that count, the newest first, and of a value only the version in force. `before`:
// only those that are older than this one of the same session.
export const newest = <K extends NewestKind>(
  { sql }: LogFile,
  run: Steps['run'],
  { kind, session, before }: Asked<K>,
): Iterable<OfKind<K>> => {
  const { log = null, term = 0, stamp = 0, seq = 0 } = before ?? {};
  const all = [session, isChat[kind], kind, log, term, stamp, seq];
  return {
    *[Symbol.iterator]() {
      const read = byFew(run, (count, after) => sql(text).all(...all, count, after));
      for (const one of read) if (isOf(kind)(one)) yield one;
    },
  };
};

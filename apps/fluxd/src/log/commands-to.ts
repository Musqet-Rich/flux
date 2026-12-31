import type { KnownEntry } from '@flux/protocol';

import { byFew } from './by-few.ts';
import type { LogFile } from './log-file.ts';
import type { Steps } from './steps.ts';

type Command = Extract<KnownEntry, { kind: 'command' }>;

// Their places are put in order first, so that only the texts of those few are read.
const text = `
  SELECT log, seq, text FROM (
    SELECT f.term, f.stamp, log, seq FROM d_about AS a CROSS JOIN d_facts AS f USING (log, seq)
    WHERE a.session = ? AND a.result = 0
    ORDER BY f.term DESC, f.stamp DESC, log DESC, seq DESC LIMIT ? OFFSET ?
  ) CROSS JOIN entries USING (log, seq)
  ORDER BY term DESC, stamp DESC, log DESC, seq DESC`;

// Every command to this session that counts, the newest first, whatever came of it. `first`: the one of
// an id that counts.
export const commandsTo = (
  { sql }: LogFile,
  run: Steps['run'],
  first: (id: string) => Command | undefined,
  session: string,
): Iterable<Command> => ({
  *[Symbol.iterator]() {
    for (const one of byFew(run, (count, after) => sql(text).all(session, count, after))) {
      if (one.kind !== 'command' || one.body.to !== session) continue;
      const counts = run(() => first(one.body.id));
      if (counts?.log === one.log && counts.seq === one.seq) yield one;
    }
  },
});

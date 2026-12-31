import type { KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

const soundIn = (rows: readonly Record<string, unknown>[]): KnownEntry[] =>
  rows.map((row) => stored.sound(row)).filter((one) => entryKinds.understands(one));

// When each session was opened that another session asked this box for, by its clock, oldest first. `after`:
// only later ones. What became of them since does not matter. A stamp is never below the time of its entry, so
// it finds them by an index.
export const openedBySessions = ({ sql }: LogFile, box: string, after: number): number[] => {
  const asked = sql(
    `SELECT log, seq, text FROM d_commands JOIN entries USING (log, seq) WHERE id IN (
       SELECT id FROM d_about WHERE session = ? AND result = 1 AND substr(log, 1, 22) = ?)`,
  );
  const isAsked = (session: string): boolean =>
    soundIn(asked.all(session, box)).some(
      ({ kind, body }) =>
        kind === 'command' && body.name === 'session.open' && body.by.startsWith('session:'),
    );
  return soundIn(
    sql(
      `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
       WHERE raises = 1 AND stamp > ? AND kind = 'session.created' AND substr(log, 1, 22) = ?`,
    ).all(after, box),
  )
    .filter(({ time, session = '' }) => time > after && isAsked(session))
    .map(({ time }) => time)
    .toSorted((a, b) => a - b);
};

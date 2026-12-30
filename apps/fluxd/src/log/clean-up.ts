import type { Place } from './about.ts';
import type { Clocks } from './clocks.ts';
import { damage } from './damage.ts';
import type { Facts } from './facts.ts';
import type { Histories } from './histories.ts';
import { histories } from './histories.ts';
import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

// Entries that go away (1-log, 3.7 and 3.8). Each leaves a hole, so the numbers below `last` are all
// held as before, and other boxes copy the hole.
export interface CleanUp extends Histories {
  // Sessions deleted 7 days ago or more of which something is still here. Whoever calls this first
  // deletes what else the box has of one, then calls `erase`. If it is killed in between, the
  // session is named again.
  toErase: () => string[];
  // Only one that `toErase` names. Says whether it was. Its words are then in no file of the log,
  // unless somebody else reads the file or this throws `DiskFullError`: then a later step sees to it.
  erase: (session: string) => boolean;
  // For a box that joins a network, before it sends anything: only the entries of its sessions go
  // with it. What others hold must not be among them, so it has no other box.
  keepSessionsOnly: () => void;
}

const week = 7 * 24 * 60 * 60 * 1000;

// What is still here of a deleted session and has to go. The usage stays, and that it is deleted:
// those have no words in them.
const remains = (file: LogFile, known: Facts, session: string): Place[] => [
  ...file
    .sql(
      `SELECT log, seq FROM d_facts
       WHERE session = ? AND kind NOT IN ('turn.ended', 'session.deleted')`,
    )
    .all(session)
    .map((row) => ({ log: String(row['log']), seq: Number(row['seq']) })),
  ...known.about(session),
];

const digAllButSessions = (file: LogFile): void => {
  const others = file.sql(
    `SELECT log, seq, text FROM entries AS e WHERE NOT EXISTS
     (SELECT 1 FROM d_facts AS f WHERE f.log = e.log AND f.seq = e.seq AND session IS NOT NULL)`,
  );
  for (const row of others.all()) {
    const value = stored.read(row);
    if (value?.type === 'hole') continue;
    const place = { log: String(row['log']), seq: Number(row['seq']) };
    // One that is damaged goes too: no other box would take it, nor what comes after it.
    if (value === undefined) damage(file).lose(place);
    damage(file).dig(place);
  }
};

export const cleanUp = (
  file: LogFile,
  known: Facts,
  toOurs: Clocks['toOurs'],
  { box, version, now }: { box: string; version: string; now: () => number },
): CleanUp => {
  const isDue = (session: string): boolean =>
    known
      .inForce('session.deleted', session)
      .some(
        (one) =>
          one.kind === 'session.deleted' &&
          one.body.deleted &&
          toOurs(one.log.slice(0, 22), one.time) + week <= now(),
      ) && remains(file, known, session).length > 0;

  return {
    ...histories(file, known, box),

    toErase: () =>
      known
        .inForce('session.deleted')
        .map(({ session = '' }) => session)
        .filter((session) => isDue(session)),

    erase: (session) => {
      const isErased = file.inOneStep(() => {
        if (!isDue(session)) return false;
        const places = remains(file, known, session);
        for (const place of places) damage(file).dig(place);
        known.forget(session, places);
        return true;
      });
      if (isErased) file.wipe();
      return isErased;
    },

    keepSessionsOnly: () => {
      file.inOneStep(() => {
        digAllButSessions(file);
        known.rebuild(version);
      });
      file.wipe();
    },
  };
};

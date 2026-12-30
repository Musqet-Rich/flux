import type { DatabaseSync } from 'node:sqlite';

import { inOneStep } from '../log/in-one-step.ts';
import { openPushFile } from './open-push-file.ts';

// What this box has dealt with, so that a restart sends nothing twice and forgets nothing that
// waits. It has no words in it, and can be lost: then what happened in the last minutes may be told
// once more.

export interface Noticed {
  session: string;
  // Since when it is as it was when this was noticed. A later one takes the place of this one.
  since: number;
}

export interface Send extends Noticed {
  // To whom.
  app: string;
  // How often it was tried, with the try that `begin` was called for. One that did not reach the
  // service does not count.
  tries: number;
  // When a try first did not reach the service.
  unreached: number | null;
}

export interface PushFile {
  // What was noticed last: that it is as it is, and why.
  reason: (session: string) => string | undefined;
  // `due`: when to judge it, or nothing if there is nothing to judge.
  notice: (one: Noticed, due: number | null, reason: string) => void;
  // To be judged by now.
  toJudge: (now: number) => Noticed[];
  // Judge it again then.
  wait: (one: Noticed, due: number) => void;
  // It was judged, and goes to these.
  settle: (one: Noticed, apps: readonly string[], due: number) => void;
  toSend: (now: number) => Send[];
  // Counts a try before it is made. If fluxd is killed during it, it is due again `due`.
  begin: (one: Send, due: number) => void;
  again: (one: Send, due: number) => void;
  // The try did not get to the service. `since`: the first time that this was so.
  missed: (one: Send, due: number, since: number) => void;
  over: (one: Send) => void;
  // When the next of all these is due.
  next: () => number | undefined;
  // The removed full boxes the push key was made anew for.
  removed: () => Set<string>;
  addRemoved: (ids: readonly string[]) => void;
  close: () => void;
}

// Nothing is ever put off for longer. What is due later than that was written before the clock was
// set back.
const longest = 2 * 60 * 60 * 1000;

const isDue = '(due <= ?1 OR due > ?1 + ?2)';
const at = 'session = ? AND since = ?';

const noticedIn = (row: Record<string, unknown>): Noticed => ({
  session: String(row['session']),
  since: Number(row['since']),
});

const setDue = (db: DatabaseSync, { session, since }: Noticed, due: number | null): void => {
  db.prepare(`UPDATE noticed SET due = ? WHERE ${at}`).run(due, session, since);
};

type Judging = Pick<PushFile, 'reason' | 'notice' | 'toJudge' | 'wait' | 'settle'>;

const judging = (db: DatabaseSync): Judging => ({
  reason: (session) => {
    const row = db.prepare('SELECT reason FROM noticed WHERE session = ?').get(session);
    return row && String(row['reason']);
  },
  notice: ({ session, since }, due, reason) => {
    inOneStep(db, () => {
      db.prepare('DELETE FROM sends WHERE session = ?').run(session);
      db.prepare('INSERT OR REPLACE INTO noticed VALUES (?, ?, ?, ?)').run(
        session,
        since,
        due,
        reason,
      );
    });
  },
  toJudge: (now) =>
    db
      .prepare(`SELECT session, since FROM noticed WHERE ${isDue}`)
      .all(now, longest)
      .map((row) => noticedIn(row)),
  wait: (one, due) => {
    setDue(db, one, due);
  },
  settle: (one, apps, due) => {
    inOneStep(db, () => {
      setDue(db, one, null);
      const add = db.prepare('INSERT OR REPLACE INTO sends VALUES (?, ?, ?, 0, ?, NULL)');
      for (const app of apps) add.run(one.session, app, one.since, due);
    });
  },
});

const sending = (
  db: DatabaseSync,
): Pick<PushFile, 'toSend' | 'begin' | 'again' | 'missed' | 'over'> => ({
  toSend: (now) =>
    db
      .prepare(`SELECT session, app, since, tries, unreached FROM sends WHERE ${isDue}`)
      .all(now, longest)
      .map((row) => {
        const { app, tries, unreached } = row;
        const { session, since } = noticedIn(row);
        return {
          session,
          since,
          app: String(app),
          tries: Number(tries),
          unreached: typeof unreached === 'number' ? unreached : null,
        };
      }),
  begin: ({ session, since, app }, due) => {
    db.prepare(`UPDATE sends SET tries = tries + 1, due = ? WHERE ${at} AND app = ?`).run(
      due,
      session,
      since,
      app,
    );
  },
  again: ({ session, since, app }, due) => {
    db.prepare(`UPDATE sends SET due = ? WHERE ${at} AND app = ?`).run(due, session, since, app);
  },
  missed: ({ session, since, app, tries }, due, first) => {
    db.prepare(`UPDATE sends SET tries = ?, due = ?, unreached = ? WHERE ${at} AND app = ?`).run(
      tries,
      due,
      first,
      session,
      since,
      app,
    );
  },
  over: ({ session, since, app }) => {
    db.prepare(`DELETE FROM sends WHERE ${at} AND app = ?`).run(session, since, app);
  },
});

const removals = (db: DatabaseSync): Pick<PushFile, 'removed' | 'addRemoved'> => ({
  removed: () => {
    const rows = db.prepare('SELECT id FROM removed').all();
    return new Set(rows.map(({ id }) => String(id)));
  },
  addRemoved: (ids) => {
    inOneStep(db, () => {
      const add = db.prepare('INSERT OR IGNORE INTO removed VALUES (?)');
      for (const id of ids) add.run(id);
    });
  },
});

export const pushFile = (path: string): PushFile => {
  const db = openPushFile(path);
  return {
    ...judging(db),
    ...sending(db),
    ...removals(db),
    next: () => {
      const row = db
        .prepare(
          `SELECT min(due) AS due FROM
           (SELECT due FROM noticed WHERE due IS NOT NULL UNION ALL SELECT due FROM sends)`,
        )
        .get();
      return typeof row?.['due'] === 'number' ? row['due'] : undefined;
    },
    close: () => {
      db.close();
    },
  };
};

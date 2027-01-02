import type { Requests, ToolDetail } from '@flux/protocol';
import { ids, toolDetails } from '@flux/protocol';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { mustHaveRoom } from '../must-have-room.ts';
import { detailText } from './detail-text.ts';
import { detailsFile } from './details-file.ts';

type Piece = Requests['detail.get']['result'];

export interface StartedTool extends Pick<ToolDetail, 'id' | 'name' | 'title'> {
  readonly session: string;
  readonly turn: string;
  readonly input: unknown;
}

export interface EndedTool {
  readonly session: string;
  readonly id: string;
  readonly output: string;
  readonly failed: boolean;
}

// Of one piece, in bytes. As base64url it stays below the size of a part (2-messages-versions, 2.4).
const pieceSize = 180_000;
// What is deleted in one go, so that fluxd does not stand still: calls, and pages of 4 KB.
const callsAtOnce = 5;
const pagesAtOnce = 500;

const textOf = (value: unknown): Uint8Array =>
  value instanceof Uint8Array ? value : new Uint8Array();

interface Whole {
  whole: Buffer;
  // Of a call: how much of it is what went in.
  given?: number;
}

// `isOpen`: whether the turn still runs. If not, nobody has heard how a call ended that has no end.
const toolsOf = (db: DatabaseSync, turn: string, isOpen: boolean): Whole | undefined => {
  const rows = db
    .prepare('SELECT id, name, title, state FROM tools WHERE turn = ? ORDER BY rowid')
    .all(turn);
  const shown = rows.map((row) =>
    row['state'] === 'running' && !isOpen ? { ...row, state: 'failed' } : row,
  );
  return rows.length === 0 ? undefined : { whole: Buffer.from(JSON.stringify(shown)) };
};

// An id names a call only together with its turn. An older app does not say which, and gets the newest.
const callOf = (db: DatabaseSync, id: string, turn: string | undefined): Whole | undefined => {
  const row =
    turn === undefined
      ? db
          .prepare('SELECT input, output FROM tools WHERE id = ? ORDER BY rowid DESC LIMIT 1')
          .get(id)
      : db.prepare('SELECT input, output FROM tools WHERE turn = ? AND id = ?').get(turn, id);
  if (row === undefined) return undefined;
  const input = textOf(row['input']);
  return { whole: detailText.join(input, textOf(row['output'])), given: input.length };
};

const pieceOf = ({ whole, ...more }: Whole, from: number): Piece => {
  const data = whole.subarray(from, from + pieceSize).toString('base64url');
  return { data, size: whole.length, ...more };
};

const freePages = (db: DatabaseSync): number =>
  Number(db.prepare('PRAGMA freelist_count').get()?.['freelist_count']);

// What the agents of this box did, for whoever opens a turn later (1-log, 2.1). None of this may
// harm a session: if the file cannot be used, that is said once and there are no details.
export class Details {
  readonly #path: string;
  readonly #warn: (sentence: string) => void;
  // Turns that run. Not in the file, so that nothing says "running" for ever if that cannot be
  // written, or if fluxd was killed.
  readonly #open = new Set<string>();
  #db: DatabaseSync | undefined;
  #isClosed = false;
  #isPutAside = false;
  #hasWarned = false;

  // `warn` says a sentence to the operator.
  constructor(path: string, warn: (sentence: string) => void) {
    this.#path = path;
    this.#warn = warn;
    this.#safely(() => {});
  }

  started({ session, turn, id, name, title, input }: StartedTool): void {
    // Nobody could ask for it.
    if (!ids.isRandom(id)) return;
    this.#open.add(turn);
    const called = name === '' ? 'tool' : name.slice(0, 300);
    this.#safely((db) => {
      mustHaveRoom(dirname(this.#path));
      db.prepare(
        `INSERT INTO tools (turn, id, session, name, title, state, input, output)
         SELECT ?, ?, ?, ?, ?, 'running', ?, x'' WHERE
         (SELECT count(*) FROM tools WHERE turn = ?) < ${toolDetails.most}
         ON CONFLICT DO NOTHING`,
      ).run(turn, id, session, called, title, detailText.cut(detailText.ofInput(input)), turn);
    });
  }

  // Its turn may be over: a subagent in the background goes on. So it is found by the session.
  ended({ session, id, output, failed }: EndedTool): void {
    this.#safely((db) => {
      mustHaveRoom(dirname(this.#path));
      db.prepare(
        `UPDATE tools SET state = ?, output = ? WHERE rowid =
         (SELECT rowid FROM tools WHERE id = ? AND session = ? AND state = 'running'
          ORDER BY rowid DESC LIMIT 1)`,
      ).run(failed ? 'failed' : 'done', detailText.cut(output), id, session);
    });
  }

  // Tools that still run count as failed from now on, unless their end comes after all.
  over(turn: string): void {
    this.#open.delete(turn);
  }

  // From byte `from` on: of the list of a turn, or of what went in and came out of a call of `turn`.
  piece(sort: 'tools' | 'text', id: string, from: number, turn?: string): Piece | undefined {
    return this.#safely((db) => {
      const found = sort === 'tools' ? toolsOf(db, id, this.#open.has(id)) : callOf(db, id, turn);
      return found && pieceOf(found, from);
    });
  }

  // What the last calls of a turn were, oldest first, and how many there are in all.
  titlesOf(turn: string, most: number): { titles: string[]; all: number } {
    const found = this.#safely((db) => ({
      titles: db
        .prepare('SELECT title FROM tools WHERE turn = ? ORDER BY rowid DESC LIMIT ?')
        .all(turn, most)
        .map(({ title }) => String(title))
        .toReversed(),
      all: Number(db.prepare('SELECT count(*) AS n FROM tools WHERE turn = ?').get(turn)?.['n']),
    }));
    return found ?? { titles: [], all: 0 };
  }

  // The sessions of which there is something.
  sessions(): string[] {
    const rows = this.#safely((db) => db.prepare('SELECT DISTINCT session FROM tools').all());
    return (rows ?? []).map(({ session }) => String(session));
  }

  // Deletes some of what there is of a session. To be called until it says that nothing is left.
  forgetSome(session: string): boolean {
    const done = this.#safely((db) => {
      // So that the side file need not grow, for which a full disk has no room.
      db.exec('PRAGMA wal_checkpoint(RESTART)');
      return db
        .prepare(
          `DELETE FROM tools WHERE rowid IN
           (SELECT rowid FROM tools WHERE session = ? LIMIT ${callsAtOnce})`,
        )
        .run(session);
    });
    return done?.changes === callsAtOnce;
  }

  // Gives the disk back some of what was deleted, in the same way. In the end nothing of it is in
  // the side file either.
  shrinkSome(): boolean {
    const isMore = this.#safely((db) => {
      const before = freePages(db);
      db.exec(`PRAGMA incremental_vacuum(${pagesAtOnce})`);
      const after = freePages(db);
      if (after > 0 && after < before) return true;
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      return false;
    });
    return isMore ?? false;
  }

  close(): void {
    this.#isClosed = true;
    this.#db?.close();
    this.#db = undefined;
  }

  // Nothing if it did not work.
  #safely<T>(step: (db: DatabaseSync) => T): T | undefined {
    if (this.#isClosed) return undefined;
    try {
      return this.#withFile(step);
    } catch {
      // Once, as it would be said for each tool. Nothing of the error, which may name what is in it.
      if (!this.#hasWarned) {
        this.#warn(
          `the details of tool calls cannot be kept in ${this.#path} at the moment. Sessions go on without them.`,
        );
      }
      this.#hasWarned = true;
      return undefined;
    }
  }

  // Opens it again if it could not be opened before. One with damage makes room for a new one, but
  // once: if that is damaged too, it is the disk.
  #withFile<T>(step: (db: DatabaseSync) => T): T {
    try {
      this.#db ??= detailsFile.open(this.#path);
      return step(this.#db);
    } catch (error) {
      if (this.#isPutAside || !detailsFile.isDamage(error)) throw error;
      this.#isPutAside = true;
      this.#db?.close();
      this.#db = undefined;
      const aside = detailsFile.putAside(this.#path);
      this.#warn(
        `the details of past tool calls were damaged, and new ones are kept in a new file. The old file is ${aside}. You can delete it.`,
      );
      return this.#withFile(step);
    }
  }
}

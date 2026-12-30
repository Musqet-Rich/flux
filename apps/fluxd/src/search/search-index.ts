import type { DatabaseSync } from 'node:sqlite';

import type { Place } from '../log/about.ts';
import { inOneStep } from '../log/in-one-step.ts';
import type { Said, SaidAfter } from '../log/sayings.ts';
import { indexWords } from './index-words.ts';
import { searchFile } from './search-file.ts';

export interface Candidate extends Place {
  // The newest have the highest.
  readonly id: number;
}

// In UTF-16 units of text. Then the next table begins.
const shardSize = 2_000_000;
// A clock can be far ahead. Up to here an id is a number that JavaScript holds exactly.
const lastStamp = 2 ** 42;
// So many texts can have the same stamp and still stand in their order.
const perStamp = 1024;
// Of 4 KB. What is moved or given back in one go.
const pagesAtOnce = 100;

const numberIn = (row: Record<string, unknown> | undefined, name: string): number =>
  Number(row?.[name] ?? 0);

const createShard = (n: number): string => `
  CREATE VIRTUAL TABLE words_${String(n)} USING
    fts5(t, content = '', detail = none, columnsize = 0, tokenize = 'ascii');
  INSERT INTO words_${String(n)} (words_${String(n)}, rank) VALUES ('secure-delete', 1);`;

// Which words are in which entry of the log. It holds no text, and nothing that it says is shown: each
// entry is looked at in the log first. All of it may throw, and then nothing has changed.
export class SearchIndex {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = searchFile.open(path);
  }

  // Up to which number this log is in it.
  done(log: string): number {
    return numberIn(this.#db.prepare('SELECT done FROM logs WHERE name = ?').get(log), 'done');
  }

  // What was read of a log, and that it was read.
  add(log: string, { said, upTo }: SaidAfter): void {
    inOneStep(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO logs (name, done) VALUES (?, ?)
           ON CONFLICT (name) DO UPDATE SET done = excluded.done`,
        )
        .run(log, upTo);
      for (const one of said) this.#put(one);
    });
  }

  // One that could not be read before. Nothing happens if it is there.
  addLate(one: Said): void {
    if (one.place.seq > this.done(one.place.log)) return;
    const base = Math.min(one.stamp, lastStamp) * perStamp;
    const known = this.#db
      .prepare('SELECT 1 FROM texts JOIN logs ON n = log WHERE id >= ? AND name = ? AND seq = ?')
      .get(base, one.place.log, one.place.seq);
    if (known !== undefined) return;
    inOneStep(this.#db, () => {
      this.#put(one);
    });
  }

  shards(): number[] {
    const rows = this.#db.prepare('SELECT n FROM shards ORDER BY n DESC').all();
    return rows.map((row) => numberIn(row, 'n'));
  }

  // The newest in this shard that are older than `below` and have all of these words, or words that
  // begin like them.
  newest(shard: number, words: readonly string[], below: number, most: number): number[] {
    const table = `words_${String(shard)}`;
    return this.#db
      .prepare(
        `SELECT rowid AS id FROM ${table} WHERE ${table} MATCH ? AND rowid < ?
         ORDER BY rowid DESC LIMIT ?`,
      )
      .all(indexWords.question(words), below, most)
      .map((row) => numberIn(row, 'id'));
  }

  placeOf(id: number): Place | undefined {
    const row = this.#db
      .prepare('SELECT name, seq FROM texts JOIN logs ON n = log WHERE id = ?')
      .get(id);
    return row && { log: String(row['name']), seq: numberIn(row, 'seq') };
  }

  // Of which there are words here.
  sessions(): string[] {
    const rows = this.#db.prepare('SELECT name FROM sessions').all();
    return rows.map((row) => String(row['name']));
  }

  // Those that were taken out. Nothing of them is put in again.
  leftOut(): string[] {
    const rows = this.#db.prepare('SELECT session FROM left_out').all();
    return rows.map((row) => String(row['session']));
  }

  // Of a session, up to `most` texts.
  textsOf(session: string, most: number): Candidate[] {
    const rows = this.#db
      .prepare(
        `SELECT id, logs.name AS log, seq FROM texts JOIN logs ON logs.n = log
         WHERE session = (SELECT n FROM sessions WHERE name = ?) LIMIT ?`,
      )
      .all(session, most);
    return rows.map((row) => ({
      id: numberIn(row, 'id'),
      log: String(row['log']),
      seq: numberIn(row, 'seq'),
    }));
  }

  // The index can only take out a text if it is told what it was.
  takeOut(all: readonly { id: number; text: string }[]): void {
    inOneStep(this.#db, () => {
      for (const { id, text } of all) {
        const row = this.#db.prepare('DELETE FROM texts WHERE id = ? RETURNING shard').get(id);
        if (row === undefined) continue;
        const table = `words_${String(numberIn(row, 'shard'))}`;
        this.#db
          .prepare(`INSERT INTO ${table} (${table}, rowid, t) VALUES ('delete', ?, ?)`)
          .run(id, indexWords.ofText(text));
      }
    });
  }

  // Once nothing of it is here.
  leaveOut(session: string): void {
    inOneStep(this.#db, () => {
      this.#db.prepare('DELETE FROM sessions WHERE name = ?').run(session);
      this.#db.prepare('INSERT OR IGNORE INTO left_out VALUES (?)').run(session);
    });
  }

  isErased(session: string): void {
    this.#db.prepare('DELETE FROM left_out WHERE session = ?').run(session);
  }

  // Moves what is in the side file into the file.
  settle(): void {
    this.#db.exec('PRAGMA wal_checkpoint(PASSIVE)');
  }

  // Gives the disk back some of what was deleted. To be called until it says that this is all. In the
  // end nothing of it is in the side file either.
  shrinkSome(): boolean {
    const free = (): number =>
      numberIn(this.#db.prepare('PRAGMA freelist_count').get(), 'freelist_count');
    const before = free();
    this.#db.exec(`PRAGMA incremental_vacuum(${String(pagesAtOnce)})`);
    const after = free();
    if (after > 0 && after < before) return true;
    this.#db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return false;
  }

  close(): void {
    this.#db.close();
  }

  #put({ place, session, stamp, text }: Said): void {
    const words = indexWords.ofText(text);
    if (words === '' || this.#isLeftOut(session)) return;
    const id = this.#freeId(Math.min(stamp, lastStamp) * perStamp);
    const shard = this.#shardFor(text.length);
    this.#db.prepare('INSERT OR IGNORE INTO sessions (name) VALUES (?)').run(session);
    this.#db
      .prepare(
        `INSERT INTO texts VALUES (?, (SELECT n FROM logs WHERE name = ?), ?,
         (SELECT n FROM sessions WHERE name = ?), ?)`,
      )
      .run(id, place.log, place.seq, session, shard);
    this.#db.prepare(`INSERT INTO words_${String(shard)} (rowid, t) VALUES (?, ?)`).run(id, words);
  }

  #isLeftOut(session: string): boolean {
    const row = this.#db.prepare('SELECT 1 FROM left_out WHERE session = ?').get(session);
    return row !== undefined;
  }

  #freeId(from: number): number {
    const last = this.#db
      .prepare('SELECT max(id) AS id FROM texts WHERE id >= ? AND id < ?')
      .get(from, from + perStamp)?.['id'];
    if (typeof last !== 'number') return from;
    return last + 1 < from + perStamp ? last + 1 : this.#freeId(from + perStamp);
  }

  #shardFor(size: number): number {
    const last = this.#db.prepare('SELECT n, size FROM shards ORDER BY n DESC LIMIT 1').get();
    const isFull = last === undefined || numberIn(last, 'size') >= shardSize;
    const n = numberIn(last, 'n') + (isFull ? 1 : 0);
    if (isFull) {
      this.#db.exec(createShard(n));
      this.#db.prepare('INSERT INTO shards VALUES (?, 0)').run(n);
    }
    this.#db.prepare('UPDATE shards SET size = size + ? WHERE n = ?').run(size, n);
    return n;
  }
}

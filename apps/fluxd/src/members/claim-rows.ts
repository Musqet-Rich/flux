import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import type { Claim } from './standings.ts';

// The claims in the file of the member list. A thief's members can each accuse all others, which is
// millions of claims. A row for each would have SQLite change a page for every few of them, and all
// of fluxd wait for the disk. So a row holds all that one member claimed in one step.

// Nothing else compares the texts, so `sum` shows a bit that went wrong.
const table = `
  CREATE TABLE claims (
    by TEXT NOT NULL, named TEXT NOT NULL, sum TEXT NOT NULL, PRIMARY KEY (by, sum)
  ) STRICT;`;

// No id has a space in it.
const sumOf = (by: string, named: string): string =>
  createHash('sha256').update(`${by} ${named}`).digest('base64url');

const byAccuser = (claims: readonly Claim[]): Map<string, Set<string>> => {
  const all = new Map<string, Set<string>>();
  for (const { by, of } of claims) {
    const named = all.get(by);
    if (named === undefined) all.set(by, new Set([of]));
    else named.add(of);
  }
  return all;
};

const insert = (db: DatabaseSync, claims: readonly Claim[]): void => {
  const row = db.prepare('INSERT OR IGNORE INTO claims (by, named, sum) VALUES (?, ?, ?)');
  for (const [by, ofs] of byAccuser(claims)) {
    const named = [...ofs].join(' ');
    row.run(by, named, sumOf(by, named));
  }
};

const forget = (db: DatabaseSync, accusers: readonly string[]): void => {
  const row = db.prepare('DELETE FROM claims WHERE by = ?');
  for (const by of accusers) row.run(by);
};

// Each once, also if two rows have it.
const read = (db: DatabaseSync): Claim[] => {
  const rows = db.prepare('SELECT by, named, sum FROM claims ORDER BY rowid').all();
  const claims = rows.flatMap((row) => {
    const by = String(row['by']);
    const named = String(row['named']);
    if (row['sum'] !== sumOf(by, named)) throw new RangeError('a row of claims is damaged');
    return named.split(' ').map((of) => ({ by, of }));
  });
  return [...byAccuser(claims)].flatMap(([by, ofs]) => [...ofs].map((of) => ({ by, of })));
};

export const claimRows = { table, insert, forget, read };

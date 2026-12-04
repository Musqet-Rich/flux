import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { atomically } from './atomically.ts';
import { DaemonError } from './daemon-error.ts';

const setup = () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE t (v INTEGER)');
  const put = (v: number): void => {
    db.prepare('INSERT INTO t (v) VALUES (?)').run(v);
  };
  const values = (): unknown[] => db.prepare('SELECT v FROM t ORDER BY v').all();
  return { db, put, values };
};

const boom = (): never => {
  throw new DaemonError('internal', 'boom');
};

test('a caught inner throw undoes only the inner writes', () => {
  const t = setup();
  atomically(t.db, () => {
    t.put(1);
    expect(() => {
      atomically(t.db, () => {
        t.put(2);
        boom();
      });
    }).toThrow('boom');
    atomically(t.db, () => {
      t.put(3);
    });
  });
  expect(t.values()).toEqual([{ v: 1 }, { v: 3 }]);
  expect(t.db.isTransaction).toBe(false);
});

test('an outer throw undoes everything', () => {
  const t = setup();
  expect(() => {
    atomically(t.db, () => {
      t.put(1);
      boom();
    });
  }).toThrow('boom');
  expect(t.values()).toEqual([]);
});

// SQLite can end the transaction by itself before the throw reaches the catch; the original
// error is still the one thrown, at either depth.
test('a transaction already rolled back is not rolled back again', () => {
  const t = setup();
  const abandon = (): never => {
    t.db.exec('ROLLBACK');
    return boom();
  };
  expect(() => atomically(t.db, abandon)).toThrow('boom');
  expect(() => atomically(t.db, () => atomically(t.db, abandon))).toThrow('boom');
  expect(t.db.isTransaction).toBe(false);
});

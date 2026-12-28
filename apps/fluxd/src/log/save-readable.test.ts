import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, onTestFinished, test } from 'vitest';

import { logFile } from './log-file.ts';
import { saveReadable } from './save-readable.ts';
import { logs } from './test/logs.ts';

const pageSize = 4096;

// The disk may put a page in the place of another. If that is the last one of the table, SQLite takes
// a row far before the end for the last.
test('all that is found by its row is kept, also if the last page is one from the beginning', () => {
  const world = logs.world();
  onTestFinished(world.close);
  const by = logs.writer('a');
  const store = world.open();
  const count = 60;
  const filling = 'x'.repeat(900);
  logs.give(store, ...Array.from({ length: count }, () => by.text('later', { filling })));
  store.close();
  const path = join(world.folder, 'log.db');
  const bytes = readFileSync(path);
  const startOf = (text: string): number => Math.floor(bytes.indexOf(text) / pageSize) * pageSize;
  const from = startOf('"seq":2,');
  bytes.copy(bytes, startOf(`"seq":${count},`), from, from + pageSize);
  writeFileSync(path, bytes);

  const old = new DatabaseSync(path, { readOnly: true });
  expect(old.prepare('SELECT max(rowid) AS last FROM entries').get()?.['last']).toBeLessThan(9);
  const fresh = logFile(join(world.folder, 'fresh.db'));
  fresh.inOneStep(() => {
    saveReadable(old, fresh);
  });
  const kept = fresh.db.prepare("SELECT seq FROM entries WHERE text <> ''").all();
  // A page has four of them at most.
  expect(kept.length).toBeGreaterThanOrEqual(count - 4);
  old.close();
  fresh.db.close();
});

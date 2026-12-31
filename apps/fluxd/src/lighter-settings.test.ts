// @full-writes
import type { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';
import { detailsFile } from './details/details-file.ts';
import { openPushFile } from './push/open-push-file.ts';

// These two may lose the last moments if the power fails, but not more: 1 is NORMAL, 0 would be OFF.
test.each<[string, (path: string) => DatabaseSync]>([
  ['details', detailsFile.open],
  ['pushes', openPushFile],
])('the file of the %s waits for the drive now and then', async (_, open) => {
  const db = open(join(await tempFolder(), 'it.db'));
  const synchronous = db.prepare('PRAGMA synchronous').get()?.['synchronous'];
  db.close();
  expect(synchronous).toBe(1);
});

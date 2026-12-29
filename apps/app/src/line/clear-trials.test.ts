import { expect, test } from 'vitest';

import { HandIndexedDb } from '../../test/hand-indexed-db.ts';
import { clearTrials } from './clear-trials.ts';

test.each(['throws', 'refuses'] as const)(
  'a storage that %s and so cannot be cleared is no fault of the start',
  async (trouble) => {
    const database = new HandIndexedDb();
    database.trouble = trouble;
    await expect(clearTrials(database.factory)).resolves.toBeUndefined();
    expect(database.open).toBe(0);
  },
);

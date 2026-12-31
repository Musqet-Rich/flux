import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { boxLog } from '../../test/box-log.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { teamIn } from '../../test/team-world.ts';
import type { LogFile } from './log-file.ts';
import { versions } from './versions.ts';

// Everything in fluxd asks for what is in force, mostly for one session. That may not take longer the more
// sessions there have been.

test('what is in force of one session is found by its session, and not by a look at all', async () => {
  const folder = await tempFolder();
  const { store } = boxLog(folder, () => 1000);
  const { add } = teamIn(store);
  const [one, other] = [add('one'), add('other')];
  store.close();
  const db = new DatabaseSync(join(folder, 'log.db'), { readOnly: true });
  onTestFinished(() => {
    db.close();
  });
  const asked: string[] = [];
  const sql = (text: string): StatementSync => {
    asked.push(text);
    return db.prepare(text);
  };
  const { inForce } = versions({ sql } as LogFile, () => {});
  expect(inForce('session.created', one).map(({ session }) => session)).toEqual([one]);
  const plan = db.prepare(`EXPLAIN QUERY PLAN ${String(asked[0])}`).all('session.created', one);
  expect(plan.map(({ detail }) => detail)).toContainEqual(
    expect.stringMatching(/d_in_force .*\(kind=\? AND session=\?\)/u),
  );
  expect(inForce('session.created').map(({ session }) => session)).toEqual([one, other]);
});

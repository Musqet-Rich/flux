// @full-writes
import { expect, test } from 'vitest';

import { atTerminal } from '../../test/at-terminal.ts';
import { wholeBox } from '../../test/whole-box.ts';
import { boxContents } from './box-contents.ts';

test('a box that runs, and one that has run, has nothing in it that is not known', async () => {
  const { start, folder } = await wholeBox();
  const box = await start();
  expect(await atTerminal(folder, 'members').code).toBe(0);
  const { own, foreign } = boxContents(folder, true);
  expect(foreign).toEqual([]);
  expect(own).toEqual(expect.arrayContaining(['key', 'members.db', 'log.db', 'terminal.sock']));
  await box.close();
  expect(boxContents(folder, true).foreign).toEqual([]);
});

import { chmodSync, mkdirSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';

import { atTerminal } from '../../test/at-terminal.ts';
import { filesIn, tempFolder } from '../../test/temp-folder.ts';
import { openDataFolder } from '../open-data-folder.ts';
import { ownFolder } from './own-folder.ts';

let folder = '';
beforeEach(async () => {
  folder = await tempFolder();
});

test('gives the real path of a folder of this user, and of one that is not there', () => {
  const link = join(folder, 'link');
  mkdirSync(join(folder, 'data'), { mode: 0o700 });
  symlinkSync(join(folder, 'data'), link);
  expect(ownFolder(link)).toBe(join(realpathSync.native(folder), 'data'));
  expect(ownFolder(join(folder, 'none'))).toBe(join(folder, 'none'));
});

test('a folder of another user is refused, by a command and by fluxd itself', async () => {
  const getuid = vi.spyOn(process, 'getuid').mockReturnValue(statSync(folder).uid + 1);
  const at = atTerminal(folder, 'members');
  expect(await at.code).toBe(1);
  expect(at.complaints[0]).toMatch(/^the data folder .* belongs to another user of this machine/u);
  expect(() => openDataFolder({ FLUXD_DATA: folder }, join(folder, 'home'))).toThrow(
    'belongs to another user of this machine',
  );
  expect(await filesIn(folder)).toEqual([]);
  getuid.mockRestore();
});

test.each([0o770, 0o702, 0o704])('one that others can use is refused: %o', (mode) => {
  chmodSync(folder, mode);
  expect(() => ownFolder(folder)).toThrow('is open to other users of this machine');
});

import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { takeVersions } from './take-versions.ts';

// The look before it refuses this too, but the folder can have become a link since then.
test('a link in place of the folder is not followed, whatever is behind it', async () => {
  const folder = await tempFolder();
  const [elsewhere, versions] = [join(folder, 'elsewhere'), join(folder, 'versions')];
  mkdirSync(join(elsewhere, '.new-abcdef'), { recursive: true });
  writeFileSync(join(elsewhere, '.new-abcdef', 'note'), 'mine');
  symlinkSync(elsewhere, versions);
  expect(takeVersions(versions)).toEqual([versions]);
  expect(existsSync(join(elsewhere, '.new-abcdef', 'note'))).toBe(true);
});

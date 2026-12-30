import { expect, test } from 'vitest';

import { folderName } from './folder-name.ts';

test.each([
  [{ remote: 'example.com/team/lantern' }, 'lantern'],
  [{ box: 'boxA-boxA_boxA-boxA_01', folder: '/srv/one/' }, 'one'],
  [undefined, 'its folder'],
])('a folder is called by its repo, or by its own name', (repo, name) => {
  expect(folderName({ repo, state: undefined })).toBe(name);
});

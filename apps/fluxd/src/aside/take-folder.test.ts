import { rcFormat } from '@flux/protocol';
import { chmodSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { filesOf, plainBox } from '../../test/plain-box.ts';
import { aside } from './aside.ts';
import { takeFolder } from './take-folder.ts';

const own = `${String(rcFormat)}\n`;

test('a start that nobody went back for leaves later data where it is, though an older box is there', async () => {
  const box = await plainBox();
  const files = {
    ...filesOf('later', `${String(rcFormat + 1)}\n`),
    ...filesOf('old', own, 'data.aside-1'),
  };
  box.put(files);
  const said = vi.fn<(sentence: string) => void>();
  // As a start calls it: it finds out by itself whether somebody went back.
  expect(() => takeFolder(box.folder, said)).toThrow('written by a later candidate');
  expect(box.files()).toEqual(files);
  expect(said).not.toHaveBeenCalled();
});

test('a key that others could read is closed to them as it comes back', async () => {
  const box = await plainBox();
  box.put(filesOf('old', own, 'data.aside-1'));
  box.put({ 'data/files/letter.txt': 'a letter' });
  chmodSync(join(box.around, 'data.aside-1/key'), 0o644);
  aside.putBack(box.folder);
  expect(statSync(join(box.folder, 'key')).mode % 0o1000).toBe(0o600);
});

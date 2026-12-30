// @full-writes
import { createHash } from 'node:crypto';
import { mkdirSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { filesIn } from '../../test/files-in.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const [ONE, TWO] = ['boxA-boxA_boxA-boxA_01-one', 'boxA-boxA_boxA-boxA_01-two'];
const largest = 20 * 1_048_576;
// What the smallest counts as.
const least = 65_536;
const tooMuch = {
  code: 'too_much',
  message: 'Too much was sent in this session. Tell the person where the file is.',
};

// One that was given before fluxd started, as it is on the disk, but with nothing written in it.
const given = (folder: string, id: string, size: number): void => {
  const place = join(folder, 'attachments', createHash('sha256').update(id).digest('hex'));
  mkdirSync(place, { recursive: true });
  const about = { id, size, by: ONE, sessions: [ONE] };
  writeFileSync(join(place, 'about.json'), JSON.stringify(about));
  writeFileSync(join(place, 'file'), '');
  truncateSync(join(place, 'file'), size);
};

test('an agent gives at most 500 MB in one session, also after a restart', async () => {
  const folder = await tempFolder();
  for (let at = 0; at < 24; at += 1) given(folder, `g${String(at)}`, largest);
  given(folder, 'last', largest - 2 * least);
  const files = filesIn(folder);
  const small = Buffer.from('# Report');
  await expect(files.keep(ONE, 'large', Buffer.alloc(2 * least + 1))).rejects.toMatchObject(
    tooMuch,
  );
  expect(files.piece('large', 0)).toBeUndefined();
  // Both at once, and then it is full to the last byte.
  await Promise.all([files.keep(ONE, 'a', small), files.keep(ONE, 'b', small)]);
  await expect(files.keep(ONE, 'c', small)).rejects.toMatchObject(tooMuch);
  const again = filesIn(folder);
  await expect(again.keep(ONE, 'c', small)).rejects.toMatchObject(tooMuch);
  expect(again.piece('a', 0)).toMatchObject({ size: 8 });
  await again.keep(TWO, 'c', small);
  expect(again.piece('c', 0)).toMatchObject({ size: 8 });
});

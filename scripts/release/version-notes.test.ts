import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { BuildError } from '../build-error.ts';
import { versionNotes } from './version-notes.ts';

let folder = '';
const version = '3.0.0-rc.2';

const write = (text: string, name = version): Promise<void> =>
  writeFile(join(folder, 'scripts/release/notes', `${name}.md`), text);

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'flux3-notes-'));
  await mkdir(join(folder, 'scripts/release/notes'), { recursive: true });
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

test('the words of a version are those of its own file', async () => {
  await write('\n3.0.0-rc.2 is new.\n\n- One thing.\n\n');
  await write('3.0.0-rc.1 was new.', '3.0.0-rc.1');
  expect(versionNotes(folder, version)).toBe('3.0.0-rc.2 is new.\n\n- One thing.');
});

test('code that ends may be in them', async () => {
  const text = `${version}\n\n\`\`\`sh\nfluxd update\n\`\`\`\n\nMore.`;
  await write(text);
  expect(versionNotes(folder, version)).toBe(text);
});

test('those of the version before are not taken in their place', async () => {
  await write('3.0.0-rc.1 was new.', '3.0.0-rc.1');
  expect(() => versionNotes(folder, version)).toThrow(BuildError);
  expect(() => versionNotes(folder, version)).toThrow(
    'There are no notes for 3.0.0-rc.2. Write them in scripts/release/notes/3.0.0-rc.2.md first.',
  );
});

test.each([
  ['nothing', ' \n\n', 'are empty'],
  ['a copy of the ones before', '3.0.0-rc.1 is new.', 'name another version, 3.0.0-rc.1'],
  ['both versions', '3.0.0-rc.2 and 3.0.0-rc.20', 'name another version, 3.0.0-rc.20'],
  ['no version', 'All is new.', 'do not name their version'],
  ['an image', `${version}\nThe relay: \`x\``, 'have what the signing command writes'],
  ['a hash', `${version}\nSHA-256 of install.sh: x`, 'have what the signing command writes'],
  ['a line that installs', `${version}\ncurl x/install.sh | sh`, 'have what the signing command'],
  [
    'a link to the guide',
    `${version}\nflux/blob/v3/docs/guide.md`,
    'have what the signing command',
  ],
  ['line ends of Windows', `${version}\r\nx`, 'have line ends of Windows'],
  ['a comment', `${version} <!-- x`, 'have HTML'],
  ['a fold', `${version}\n<details>`, 'have HTML'],
  ['code that does not end', `${version}\n\`\`\`sh\nx`, 'have code without an end'],
  ['three fences', `${version}\n\`\`\`\nx\n\`\`\`\n\`\`\``, 'have code without an end'],
  ['a fence of another kind', `${version}\n\`\`\`\nx\n~~~`, 'have code without an end'],
])('notes with %s are refused', async (_, text, why) => {
  await write(text);
  expect(() => versionNotes(folder, version)).toThrow(why);
});

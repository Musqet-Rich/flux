// @full-writes
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { flushedIn } from '../test/flushed-in.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { addressKey } from './address-key.ts';
import { givenMessages } from './agent/pi/given-messages.ts';
import { writeWhole } from './aside/write-whole.ts';
import { lastAwake } from './away/last-awake.ts';
import { boxKey } from './box-key.ts';

// What fluxd writes beside the log is on the drive before it is relied on: the content before the file
// gets its name, and the name before fluxd goes on. If the power fails nothing else shows whether it was.

const line = { line: 'dropped', id: 'a' } as const;

test.each<[string, (folder: string) => unknown, string[]]>([
  [
    'the key',
    (folder) => boxKey.make(join(folder, 'key')),
    ['write key', 'flush key', 'flush folder'],
  ],
  [
    'the format of the data, and where a box was moved',
    (folder) => {
      writeWhole(join(folder, 'format'), '1\n');
    },
    ['write format.new', 'flush format.new', 'name format', 'flush folder'],
  ],
  [
    'the secret for addresses',
    addressKey,
    ['write address-key.new', 'flush address-key.new', 'name address-key', 'flush folder'],
  ],
  // Its name may be lost with the power: then the note before it counts.
  [
    'when it was last awake',
    (folder) => {
      lastAwake(folder).write(1000);
    },
    ['write last-awake.new', 'flush last-awake.new', 'name last-awake'],
  ],
  [
    'what was given to Pi',
    (folder) => {
      givenMessages(join(folder, 'given')).add(line);
    },
    ['write given', 'flush given'],
  ],
])('%s', async (_, act, steps) => {
  const folder = await tempFolder();
  expect(await flushedIn(folder, () => act(folder))).toEqual(steps);
});

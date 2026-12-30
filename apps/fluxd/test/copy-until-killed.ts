import { open } from 'node:fs/promises';

import { copyIn } from '../src/files/copy-in.ts';
import { sharedFolder } from '../src/files/shared-folder.ts';

// A program that copies this file into the shared folder of a box with this data folder, over and over
// until it is killed: `copy-until-killed.ts <data folder> <file>`.
const [data = '', path = ''] = process.argv.slice(2);

const shared = sharedFolder(data);
const file = await open(path);
const again = async (): Promise<void> => {
  const given = await copyIn(shared, file, 'large.bin');
  await given?.undo();
  await again();
};
console.log('begins');
await again();

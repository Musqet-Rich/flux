import { renameSync } from 'node:fs';
import { join } from 'node:path';

import type { BoxKey } from './box-key.ts';
import { boxKey } from './box-key.ts';
import { addRecord } from './members/add-record.ts';
import type { MembersFile } from './members/members-file.ts';
import { StartError } from './start-error.ts';
import { syncFolder } from './sync-folder.ts';

// What makes this box itself: its key and its member list. Both or neither. The first start makes
// them in this order, so that a crash at any point is told from a file that was lost:
//
// 1. the key, in `key.new`;
// 2. the member list, in one step, with the id of this box and its own `add`;
// 3. `key.new` becomes `key`.

const putBack = 'Put it back from a backup, or move the whole folder away to start as a new box.';

const lost = (folder: string, what: string): StartError =>
  new StartError(`${folder} has no ${what} any more, though this box had one. ${putBack}`);

const settle = (folder: string): void => {
  renameSync(join(folder, 'key.new'), join(folder, 'key'));
  syncFolder(folder);
};

const firstStart = async (folder: string, file: MembersFile, time: number): Promise<BoxKey> => {
  const key = await boxKey.make(join(folder, 'key.new'));
  const own = await addRecord({ key: key.pair.publicKey, type: 'full' }, key.id, time);
  file.begin(key.id, { text: own.text, heard: time });
  settle(folder);
  return key;
};

// The key of the box whose member list this is. Makes both if there is neither.
export const findKey = async (folder: string, file: MembersFile, time: number): Promise<BoxKey> => {
  const { box } = file.read();
  const key = await boxKey.read(join(folder, 'key'));
  if (box === undefined) {
    if (key !== undefined) throw lost(folder, 'member list');
    return firstStart(folder, file, time);
  }
  const found = key ?? (await boxKey.read(join(folder, 'key.new')));
  if (found === undefined) throw lost(folder, 'key');
  if (found.id !== box) {
    throw new StartError(
      `the key and the member list in ${folder} are of two different boxes. ${putBack}`,
    );
  }
  if (key === undefined) settle(folder);
  return found;
};

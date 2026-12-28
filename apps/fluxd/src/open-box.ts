import type { KeyPair } from '@flux/protocol';
import { join } from 'node:path';

import { findKey } from './find-key.ts';
import { holdFolder } from './hold-folder.ts';
import type { Members } from './members/members.ts';
import { members } from './members/members.ts';
import type { MembersFile } from './members/members-file.ts';
import { membersFile } from './members/members-file.ts';
import type { BoxLog } from './open-log.ts';
import { openLog } from './open-log.ts';
import { startTrouble } from './start-trouble.ts';
import { version } from './version.ts';

export interface Box {
  id: string;
  pair: KeyPair;
  members: Members;
  log: BoxLog;
  // Lets another fluxd have the folder. Twice is as good as once.
  close: () => void;
}

// This box, with its key, its members and its log, in this order. The folder is one from
// `openDataFolder`. `warn` says a sentence to the operator.
export const openBox = async (
  folder: string,
  now: () => number = Date.now,
  warn: (sentence: string) => void = () => {},
): Promise<Box> => {
  const release = holdFolder(folder);
  let file: MembersFile | undefined;
  let log: BoxLog | undefined;
  const close = (): void => {
    log?.store.close();
    log = undefined;
    file?.close();
    file = undefined;
    release();
  };
  try {
    const path = join(folder, 'members.db');
    file = membersFile(path);
    const { id, pair } = await findKey(folder, file, now());
    const list = await members(file, id, path, now, warn);
    log = openLog(folder, { box: id, version, members: list, warn });
    return { id, pair, members: list, log, close };
  } catch (error) {
    close();
    throw startTrouble(error, folder);
  }
};

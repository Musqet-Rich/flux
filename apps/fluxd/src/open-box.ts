import type { KeyPair } from '@flux/protocol';
import { join } from 'node:path';

import { errorCode } from './error-code.ts';
import { findKey } from './find-key.ts';
import { holdFolder } from './hold-folder.ts';
import type { Members } from './members/members.ts';
import { members } from './members/members.ts';
import type { MembersFile } from './members/members-file.ts';
import { membersFile } from './members/members-file.ts';
import { NotStoredError } from './members/not-stored-error.ts';
import { StartError } from './start-error.ts';

export interface Box {
  id: string;
  pair: KeyPair;
  members: Members;
  // Lets another fluxd have the folder.
  close: () => void;
}

// This box, with its key and its members. The folder is one from `openDataFolder`. `warn` says a
// sentence to the operator.
export const openBox = async (
  folder: string,
  now: () => number = Date.now,
  warn: (sentence: string) => void = () => {},
): Promise<Box> => {
  const release = holdFolder(folder);
  let file: MembersFile | undefined;
  const close = (): void => {
    file?.close();
    release();
  };
  try {
    const path = join(folder, 'members.db');
    file = membersFile(path);
    const { id, pair } = await findKey(folder, file, now());
    return { id, pair, members: await members(file, id, path, now, warn), close };
  } catch (error) {
    close();
    if (error instanceof StartError) throw error;
    if (error instanceof NotStoredError) throw new StartError(error.message);
    const code = errorCode(error);
    if (code === undefined) throw error;
    throw new StartError(`the data folder ${folder} cannot be used: ${code}`);
  }
};

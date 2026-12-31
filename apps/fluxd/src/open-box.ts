import { buildStamp, type KeyPair } from '@flux/protocol';
import { join } from 'node:path';

import { takeFolder } from './aside/take-folder.ts';
import { featuresOf } from './features-of.ts';
import { findKey } from './find-key.ts';
import type { Members } from './members/members.ts';
import { members } from './members/members.ts';
import type { MembersFile } from './members/members-file.ts';
import { membersFile } from './members/members-file.ts';
import type { BoxLog } from './open-log.ts';
import { openLog } from './open-log.ts';
import { startTrouble } from './start-trouble.ts';

export interface Box {
  id: string;
  pair: KeyPair;
  members: Members;
  log: BoxLog;
  // Says a sentence to the operator, until this is closed.
  warn: (sentence: string) => void;
  // Of this fluxd, as its log has it.
  version: string;
  // As it tells them to whoever connects.
  features: readonly string[];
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
  const { version } = buildStamp;
  let file: MembersFile | undefined;
  let log: BoxLog | undefined;
  let isClosed = false;
  // What is still under way then finds the box closed, which is no news for the operator.
  const say = (sentence: string): void => {
    if (!isClosed) warn(sentence);
  };
  const release = takeFolder(folder, say);
  const close = (): void => {
    isClosed = true;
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
    const list = await members(file, id, path, now, say);
    log = openLog(folder, { box: id, version, members: list, warn: say, now });
    const features = featuresOf(list, id);
    return { id, pair, members: list, log, version, features, warn: say, close };
  } catch (error) {
    close();
    throw startTrouble(error, folder);
  }
};

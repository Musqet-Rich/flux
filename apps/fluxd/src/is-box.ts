import { ids } from '@flux/protocol';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { isMemberList } from './is-member-list.ts';

const content = (path: string): Buffer | undefined => {
  try {
    return readFileSync(path);
  } catch {
    return undefined;
  }
};

const keyStart = '{"id":"';
const isKey = (file: Buffer | undefined): boolean => {
  const text = file?.toString('latin1') ?? '';
  const id = text.slice(keyStart.length, keyStart.length + 22);
  return text.startsWith(keyStart) && ids.isMember(id);
};

// Whether there is the key or the member list of a box in this folder. Only looks.
export const isBox = (folder: string): boolean =>
  isKey(content(join(folder, 'key'))) || isMemberList(join(folder, 'members.db'));

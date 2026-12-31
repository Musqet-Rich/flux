import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { holdFolder } from '../hold-folder.ts';
import { members } from '../members/members.ts';
import { membersFile } from '../members/members-file.ts';
import { memberText } from '../terminal/member-text.ts';
import { presentMembers } from '../terminal/present-members.ts';

// The members of a box that was set aside in this folder, as `fluxd members` shows them. Throws if the list
// cannot be read.
export const membersAside = async (folder: string): Promise<string> => {
  const path = join(folder, 'members.db');
  if (!existsSync(path)) throw new TypeError(`there is no ${path}`);
  const release = holdFolder(folder);
  try {
    const file = membersFile(path);
    try {
      const self = file.read().box ?? '';
      const list = await members(file, self, path);
      const text = memberText(list, self);
      return presentMembers(list)
        .map((member) => `${text.whole(member)}\n`)
        .join('');
    } finally {
      file.close();
    }
  } finally {
    release();
  }
};

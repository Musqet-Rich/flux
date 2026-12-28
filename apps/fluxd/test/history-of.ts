import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { tempFolder } from './temp-folder.ts';

// An account folder with the history of one session, in which one message was read.
export const historyOf = async (session: string, read: string): Promise<string> => {
  const accountFolder = await tempFolder();
  const folder = join(accountFolder, 'projects', 'one');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `${session}.jsonl`), JSON.stringify({ type: 'user', uuid: read }));
  return accountFolder;
};

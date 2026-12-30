import type { Requests } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';

interface Folder {
  session: string;
  // Its shared folder is meant, and not that of the session.
  box: string | undefined;
  // Empty for the folder itself.
  path: string;
}

// What is in the folder of a session, or in the one that a box shares with all its sessions. A box from
// before there was such a folder does not understand the question.
export const listFolder = async (
  { ask }: Pick<Connection, 'ask'>,
  { session, box, path }: Folder,
): Promise<Requests['files.list']['result']> => {
  const inside = path !== '' && { path };
  if (box === undefined) return ask('files.list', { session, ...inside }, session);
  try {
    return await ask('files.list', { box, ...inside }, box);
  } catch (error) {
    const isOlder = error instanceof AskError && error.code === 'bad_request';
    throw isOlder ? AskError.own('unsupported', 'this box has no shared folder yet') : error;
  }
};

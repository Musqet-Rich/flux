import type { Requests } from '@flux/protocol';
import { useCallback } from 'react';

import { listFolder } from '../files/list-folder.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { Reading } from './useReading.ts';
import { useReading } from './useReading.ts';

export interface FolderAsked {
  parts: Pick<AppParts, 'connection'>;
  session: string;
  // Its shared folder is meant, and not that of the session.
  box?: string | undefined;
  // Another one if it may have changed since.
  when: string;
}

// What is in one folder. `path`: from the first one, which is empty for that one itself.
export const useFolder = (
  { parts: { connection }, session, box, when }: FolderAsked,
  path: string,
): Reading<Requests['files.list']['result']> => {
  const ask = useCallback(
    () => listFolder(connection, { session, box, path }),
    [connection, session, box, path],
  );
  return useReading(ask, { when, isHeld: false });
};

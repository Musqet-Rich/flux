import type { LeftFolder } from '@flux/protocol';
import { useEffect, useState } from 'react';

import type { AppParts } from '../page/app-parts.ts';

const none: readonly LeftFolder[] = [];

// The folders of sessions that are gone, as this box says when it is asked. None as long as it has not
// said it, as one that is away or of an earlier 3.0.
export const useLeftFolders = (
  { connection }: Pick<AppParts, 'connection'>,
  box: string,
): readonly LeftFolder[] => {
  const [folders, setFolders] = useState(none);
  useEffect(() => {
    let isWanted = true;
    const load = async (): Promise<void> => {
      try {
        const said = await connection.ask('box.left', {}, box);
        if (isWanted) setFolders(said.folders);
      } catch {
        // It is asked again when it is opened again.
      }
    };
    void load();
    return () => {
      isWanted = false;
    };
  }, [connection, box]);
  return folders;
};

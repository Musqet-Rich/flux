import type { SessionRow } from '@flux/protocol';
import { useEffect, useState } from 'react';

import { AskError } from '../connection/ask-error.ts';
import type { WorktreeLook } from '../details/look-text.ts';
import type { AppParts } from '../page/app-parts.ts';

// Asks the box of a session whether its worktree may go, once this is drawn. What one box said says
// nothing of the next one, if the session goes to another.
export const useWorktreeLook = (
  { connection }: Pick<AppParts, 'connection'>,
  { session, owner }: SessionRow,
): WorktreeLook => {
  const [last, setLast] = useState<{ owner: string; look: WorktreeLook }>();
  useEffect(() => {
    let isWanted = true;
    const load = async (): Promise<WorktreeLook> => {
      try {
        const { why, ...rest } = await connection.ask('worktree.look', { session }, owner);
        return typeof why === 'string' ? { state: 'stays', why } : { state: 'free', ...rest };
      } catch (error) {
        return { state: 'failed', code: error instanceof AskError ? error.code : undefined };
      }
    };
    const show = async (): Promise<void> => {
      const look = await load();
      if (isWanted) setLast({ owner, look });
    };
    void show();
    return () => {
      isWanted = false;
    };
  }, [connection, session, owner]);
  return last?.owner === owner ? last.look : { state: 'looking' };
};

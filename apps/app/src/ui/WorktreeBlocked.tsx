import type { SessionRow } from '@flux/protocol';
import type { ReactElement } from 'react';

import { useWorktreeLook } from '../hooks/useWorktreeLook.ts';
import type { AppParts } from '../page/app-parts.ts';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  row: SessionRow;
}

// What stood in the way of removing a worktree. The answer to the command does not say it, so its
// box is asked how it is now. That look does not find all that can stop a removal: what the agent
// started may not end. The note that its box wrote in the chat has the reason.
export const WorktreeBlocked = ({ parts, row }: Props): ReactElement => {
  const look = useWorktreeLook(parts, row);
  if (look.state === 'stays') return <>The worktree was not removed. {look.why}</>;
  return look.state === 'free' ? (
    <>
      The worktree was not removed. Its box sees nothing in the way now, so you can try again. If it
      stays then too, a note in the chat says why.
    </>
  ) : (
    <>The worktree was not removed: something stood in the way.</>
  );
};

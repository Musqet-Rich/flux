import type { SessionRow } from '@flux/protocol';
import type { ReactElement } from 'react';

import { useWorktreeLook } from '../hooks/useWorktreeLook.ts';
import type { AppParts } from '../page/app-parts.ts';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  row: SessionRow;
}

// What stood in the way of removing a worktree. The answer to the command does not say it, so its
// box is asked how it is now.
export const WorktreeBlocked = ({ parts, row }: Props): ReactElement => {
  const look = useWorktreeLook(parts, row);
  if (look.state === 'stays') return <>The worktree was not removed. {look.why}</>;
  return look.state === 'free' ? (
    <>The worktree was not removed. What stood in the way is gone by now, so you can try again.</>
  ) : (
    <>The worktree was not removed: something stood in the way.</>
  );
};

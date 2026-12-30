import type { ReactElement } from 'react';
import { useState } from 'react';

import { worktree } from '../details/worktree.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { WorktreeAsked } from './WorktreeAsked.tsx';
import { WorktreeBlocked } from './WorktreeBlocked.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
  isAwake: boolean | undefined;
}

// The way to remove the folder that Flux made for a session, and what became of it. It is called
// removed only once its box has said so.
export const Worktree = ({ parts, found: { row }, isAwake }: Props): ReactElement | null => {
  const { connection, clock, actions } = parts;
  const [isOpen, setIsOpen] = useState(false);
  // Whoever looked at removing it is told that it is gone, also if another device was first.
  const [hasLooked, setHasLooked] = useState(false);
  const commands = useWatched(connection.commands);
  const isUp = useWatched(connection).state === 'ready';
  // The time of a command is over by our own clock.
  const now = useWatched(clock) - clock.ahead();
  const state = row.state ?? undefined;
  const isThere = worktree.isThere(state);
  if (!isThere && !(hasLooked && worktree.isGone(state))) return null;
  const removal = worktree.removal(commands, row.session, { isUp, isAwake, now });
  const said = isThere ? removal.text : 'The worktree was removed.';
  return (
    <div className="acts tree" data-row tabIndex={-1}>
      {isThere ? (
        <button
          type="button"
          className="btn"
          aria-disabled={removal.isAsked}
          onClick={() => {
            if (removal.isAsked) return;
            setHasLooked(true);
            setIsOpen(true);
          }}
        >
          Remove worktree…
        </button>
      ) : null}
      <output className={isThere && removal.isBad ? 'small bad' : 'small muted'}>
        {isThere && removal.isBlocked ? <WorktreeBlocked {...{ parts, row }} /> : said}
      </output>
      {isThere && isOpen ? (
        <WorktreeAsked
          {...{ parts, row }}
          remove={() => {
            actions.removeWorktree(row.session);
          }}
          close={() => {
            setIsOpen(false);
          }}
        />
      ) : null}
    </div>
  );
};

import type { Repo, SessionState } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { madeUpRepos } from './made-up-repos.ts';
import type { Draft } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';
import { pretendWorktree } from './pretend-worktree.ts';

interface WorktreeParts {
  sessions: PretendSessions;
  clock: Clock;
  // Milliseconds that one takes.
  pace: number;
  stateOf: (session: string) => SessionState | undefined;
  state: (session: string, change: Partial<SessionState>) => Draft;
  note: (session: string, text: string) => Draft;
  write: (drafts: readonly Draft[]) => void;
  // It has a folder now.
  made: (session: string) => void;
}

// While one is being made (4-session-life, 3.1).
const underWay: Partial<SessionState> = { run: 'working', why: null, doing: 'worktree' };

const lastPart = (path: string): string => path.split('/').at(-1) ?? path;

const folderOf = (repo: Repo, session: string): string =>
  `/home/you/worktrees/${lastPart(repo.remote ?? repo.folder ?? '')}-${session.slice(-4)}`;

// Gives sessions their worktrees, before their first turn.
export class PretendWorktrees {
  readonly #parts: WorktreeParts;
  // Those that failed once. The next try works.
  readonly #failed = new Set<string>();

  constructor(parts: WorktreeParts) {
    this.#parts = parts;
  }

  // Whether the session is to have one and lacks it, so that no turn may start.
  lacks(session: string): boolean {
    const { doing, why, folder } = this.#parts.stateOf(session) ?? {};
    return doing === 'worktree' || (why === 'worktree_failed' && folder === null);
  }

  // What is written when the session is opened, or tried again.
  begun(session: string, more: Partial<SessionState> = {}): Draft {
    return this.#parts.state(session, { ...underWay, ...more });
  }

  // What is written when somebody wants it removed.
  removed(session: string): { isRemoved: boolean; drafts: Draft[] } {
    const { sessions, state, note } = this.#parts;
    const { why } = pretendWorktree(sessions, session);
    return why === null
      ? {
          isRemoved: true,
          drafts: [note(session, 'The worktree was removed.'), state(session, { folder: null })],
        }
      : { isRemoved: false, drafts: [note(session, `The worktree was not removed. ${why}`)] };
  }

  // Makes it, a while after that was written.
  make(session: string): void {
    const { clock, pace } = this.#parts;
    clock.after(pace, () => {
      const { stateOf, state, note, write, made } = this.#parts;
      const { repo, branch } = stateOf(session) ?? {};
      if (repo === null || repo === undefined) return;
      if (repo.remote === madeUpRepos.fails && !this.#failed.has(session)) {
        this.#failed.add(session);
        const why = { run: 'needs_you', why: 'worktree_failed', doing: 'none' } as const;
        write([note(session, 'The remote did not answer in time.'), state(session, why)]);
        return;
      }
      const own = branch ?? `flux/${session.slice(-8)}`;
      const folder = folderOf(repo, session);
      const text = `It works in ${folder}, on the branch ${own}.`;
      const change = { run: 'finished', doing: 'none', folder, branch: own } as const;
      write([note(session, text), state(session, change)]);
      made(session);
    });
  }
}

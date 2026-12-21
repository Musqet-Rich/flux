import type { DatabaseSync } from 'node:sqlite';

import type { SessionStore } from '../create-session-store.ts';
import type { ProcessRegistry } from '../processes/create-process-registry.ts';
import { openProcessRegistry } from '../processes/open-process-registry.ts';
import type { Housekeeping } from './create-housekeeping.ts';
import { createHousekeeping } from './create-housekeeping.ts';
import type { MergedServices } from './merged-worktree.ts';
import { mergedWorktree } from './merged-worktree.ts';

// What the daemon clears up after the sessions, opened together since each acts on an archive
// (ADR 0063 § 14 and slice 32): the processes their agents started, the worktree of merged work,
// and the deleted sessions' events.

export interface Upkeep {
  // What each session's agent started (ADR 0063 § 14); sampled from the start until the stop.
  processes: ProcessRegistry;
  // The event log's daily prune of deleted sessions; from the start until the stop.
  housekeeping: Housekeeping;
  // Whether a plain archive may remove the session's worktree, its work merged.
  mergedWorktree: ReturnType<typeof mergedWorktree.fromServices>;
}

export interface UpkeepSources extends MergedServices {
  db: DatabaseSync;
  sessions: Pick<SessionStore, 'list'>;
  closeGraceMs?: number | undefined;
}

export const openUpkeep = (sources: UpkeepSources): Upkeep => ({
  processes: openProcessRegistry(sources.sessions, sources.closeGraceMs),
  housekeeping: createHousekeeping(sources.db),
  mergedWorktree: mergedWorktree.fromServices(sources),
});

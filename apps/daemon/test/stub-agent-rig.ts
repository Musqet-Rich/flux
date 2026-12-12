import type { FluxEvent, HarnessKind } from '@flux/protocol';

import type { AgentProcess } from '../src/claude/spawn-claude.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createGitService } from '../src/create-git-service.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import type {
  AgentAdapter,
  SessionSupervisor,
  SpawnRequest,
} from '../src/create-session-supervisor.ts';
import { createSessionSupervisor } from '../src/create-session-supervisor.ts';
import { openDatabase } from '../src/open-database.ts';
import { tempWorktree } from './temp-worktree.ts';

// A real supervisor over a write side the test builds (a stub process, or a harness's own spawn
// with an injected child), for the harness traps a fixture-replaying binary cannot time:
// what happens between a write and the harness's first line, or after a run is cut short.

export interface StubRig {
  supervisor: SessionSupervisor;
  emitted: FluxEvent[];
  spawns: SpawnRequest[];
  // The session's stored agent session id, which a turn's first line sets.
  agentSessionId: () => string | null;
  // Each exit as the router heard it: whether someone caused it (an interrupt or a close).
  exits: boolean[];
}

export const stubAgentRig = async (
  harness: HarnessKind,
  adapter: (worktree: string) => AgentAdapter,
  spawn: (request: SpawnRequest) => AgentProcess,
  interruptGraceMs?: number,
): Promise<StubRig> => {
  const worktree = await tempWorktree();
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const git = createGitService();
  const branch = await git.head(worktree);
  const record = sessions.create({
    session: 's1',
    title: 't',
    repo: worktree,
    worktree,
    branch,
    base: 'HEAD',
    harness,
  });
  const emitted: FluxEvent[] = [];
  const spawns: SpawnRequest[] = [];
  const exits: boolean[] = [];
  const router = {
    closed: (): void => {},
    limited: (): void => {},
    exited: (_session: string, caused: boolean): void => void exits.push(caused),
  };
  const supervisor = createSessionSupervisor({
    record,
    log,
    sessions,
    git,
    adapter: adapter(worktree),
    spawn: (request) => {
      spawns.push(request);
      return spawn(request);
    },
    emit: (event) => void emitted.push(event),
    emitEphemeral: () => {},
    router,
    ...(interruptGraceMs === undefined ? {} : { interruptGraceMs }),
  });
  const agentSessionId = (): string | null => sessions.get('s1').agentSessionId;
  return { supervisor, emitted, spawns, agentSessionId, exits };
};

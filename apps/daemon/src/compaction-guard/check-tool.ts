import { resolve } from 'node:path';

import type { SessionStore } from '../create-session-store.ts';
import type { SessionSupervisor } from '../supervisor-types.ts';
import { hasManager } from '../tree/has-manager.ts';
import type { GuardVerdict } from './guard-verdict.ts';
import { guardVerdict } from './guard-verdict.ts';

// The daemon's half of the compaction guard (ADR 0063 § 6.5): the PreToolUse hook asks, before
// each tool call, whether the running turn may make it. Whether the session is managed is read
// at each call, as the report gate does (report-gate/is-gated.ts), so a session moved in the tree
// is judged where it sits now. A write to the notes file is told apart by its path, resolved in
// the session's worktree as the agent's own tools resolve it.

export interface ToolCheck {
  session: string;
  tool: string;
  // The call's `file_path`, for the tools that write one.
  path?: string;
}

export interface CheckToolOptions {
  sessions: Pick<SessionStore, 'get'>;
  supervisor: Pick<SessionSupervisor, 'toolCalled'>;
}

const writers = new Set(['Write', 'Edit', 'MultiEdit']);

const notesWrite = (worktree: string, request: ToolCheck): boolean =>
  writers.has(request.tool) &&
  request.path !== undefined &&
  resolve(worktree, request.path) === resolve(worktree, '.flux', 'state.md');

export const checkTool = (options: CheckToolOptions, request: ToolCheck): GuardVerdict => {
  const record = options.sessions.get(request.session);
  if (record.harness !== 'claude') return {};
  const { sinceWarning, overDeny } = options.supervisor.toolCalled();
  return guardVerdict.decide({
    tool: request.tool,
    notesWrite: notesWrite(record.worktree, request),
    managed: hasManager(options.sessions, request.session),
    sinceWarning,
    overDeny,
  });
};

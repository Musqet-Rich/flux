import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import type { AgentTools } from '@flux/protocol';

import type { SessionStore } from '../create-session-store.ts';
import type { SessionSupervisor } from '../supervisor-types.ts';
import { hasManager } from '../tree/has-manager.ts';
import type { GuardVerdict } from './guard-verdict.ts';
import { guardVerdict } from './guard-verdict.ts';

// The daemon's half of the compaction guard (ADR 0063 § 6.5): the PreToolUse hook asks, before
// each tool call, whether the running turn may make it. Whether the session is managed is read
// at each call, as the report gate does (report-gate/is-gated.ts), so a session moved in the tree
// is judged where it sits now. A call on the notes file (the write, and the read Claude needs before
// it may edit one) is told apart by its path, resolved in the session's worktree or the real path
// Claude gives under a symlinked one. A subagent's calls are neither counted nor denied: its
// context is not the session's, and the main thread's next call after it is checked.

export interface ToolCheck {
  session: string;
  tool: string;
  // The call's `file_path`, for the tools that take one.
  path?: string;
  // The call is a subagent's (the hook input's `agent_id`).
  subagent?: boolean;
}

export interface CheckToolOptions {
  sessions: Pick<SessionStore, 'get'>;
  supervisor: Pick<SessionSupervisor, 'toolCalled'>;
}

const notesTools = new Set(['Read', 'Write', 'Edit', 'MultiEdit']);
const editors = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];

// A session whose only tool that writes a file is Bash saves its notes with it, so its Bash calls
// pass as its notes write would.
const bashWrites = (tools?: AgentTools): boolean => {
  const list = tools?.list ?? [];
  if (tools?.mode === 'allow')
    return list.includes('Bash') && !editors.some((e) => list.includes(e));
  if (tools?.mode === 'deny')
    return !list.includes('Bash') && editors.every((e) => list.includes(e));
  return false;
};

const real = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

const notesCall = (
  worktree: string,
  tools: AgentTools | undefined,
  request: ToolCheck,
): boolean => {
  if (request.tool === 'Bash') return bashWrites(tools);
  if (!notesTools.has(request.tool) || request.path === undefined) return false;
  const path = resolve(worktree, request.path);
  return [worktree, real(worktree)].some((root) => path === resolve(root, '.flux', 'state.md'));
};

export const checkTool = (options: CheckToolOptions, request: ToolCheck): GuardVerdict => {
  const record = options.sessions.get(request.session);
  if (record.harness !== 'claude' || request.subagent === true) return {};
  const { sinceWarning, overDeny } = options.supervisor.toolCalled();
  return guardVerdict.decide({
    tool: request.tool,
    notesCall: notesCall(record.worktree, record.tools, request),
    managed: hasManager(options.sessions, request.session),
    sinceWarning,
    overDeny,
  });
};

import type { SessionStore } from './create-session-store.ts';
import { toolHookSettings } from './compaction-guard/tool-hook-settings.ts';
import { stopHookSettings } from './report-gate/stop-hook-settings.ts';

// The `--settings` value that installs a Claude session's agent hooks, checked at every spawn and
// resume: the compaction guard's PreToolUse hook (ADR 0063 § 6.5) always, and the report gate's
// Stop hook (§ 4.1) when the gate covers the session. `--settings` adds them alongside the
// operator's own hooks (fixtures/claude/README-routing.md). Pi and opencode have no such hooks.

// Re-exported so create-agent-commands.ts, which places the file both end up in, stays within its
// dependency budget.
export { startSettings } from './claude/start-settings.ts';

export interface HookGroup {
  hooks: { type: 'command'; command: string }[];
}

export const agentHookSettings =
  (controlSocket: string, gate?: boolean) =>
  (sessions: Pick<SessionStore, 'get'>, session: string): string | undefined => {
    if (sessions.get(session).harness !== 'claude') return undefined;
    const stop = stopHookSettings(controlSocket, gate)(sessions, session);
    const hooks = {
      PreToolUse: toolHookSettings(controlSocket, session),
      ...(stop === undefined ? {} : { Stop: stop }),
    };
    return JSON.stringify({ hooks });
  };

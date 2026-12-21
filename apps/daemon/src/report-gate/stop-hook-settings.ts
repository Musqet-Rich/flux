import type { SessionStore } from '../create-session-store.ts';
import type { HookGroup } from '../agent-hook-settings.ts';
import { agentHookCommand } from '../agent-hook-command.ts';
import { isGated } from './is-gated.ts';

// The report gate's Stop hook (ADR 0063 § 4.1), or none when the gate does not cover the session.
// Checked at every spawn and resume, as part of the session's `--settings` (agent-hook-settings.ts).

export const stopHookSettings =
  (controlSocket: string, gate?: boolean) =>
  (sessions: Pick<SessionStore, 'get'>, session: string): HookGroup[] | undefined =>
    isGated(sessions, sessions.get(session), gate)
      ? [
          {
            hooks: [
              { type: 'command', command: agentHookCommand('--stop-hook', controlSocket, session) },
            ],
          },
        ]
      : undefined;

import type { HookGroup } from '../agent-hook-settings.ts';
import { agentHookCommand } from '../agent-hook-command.ts';

// The compaction guard's PreToolUse hook (ADR 0063 § 6.5), with no matcher, so it runs before
// every tool call, the Flux tools' included. Every Claude session has it: the daemon decides at
// each call whether it applies (check-tool.ts), so a session moved in the tree is judged where it
// sits now.

export const toolHookSettings = (controlSocket: string, session: string): HookGroup[] => [
  {
    hooks: [{ type: 'command', command: agentHookCommand('--tool-hook', controlSocket, session) }],
  },
];

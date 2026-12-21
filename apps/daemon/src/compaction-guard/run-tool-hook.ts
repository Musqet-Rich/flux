import { guards } from '@flux/protocol';

import { hookRun } from '../hook-run.ts';
import { mcpControl } from '../mcp-control.ts';

// The compaction guard's PreToolUse hook (ADR 0063 § 6.5): `flux-mcp --tool-hook --session <id>
// --socket <path>`, run by Claude before each tool call with the hook input on stdin. It asks the
// daemon whether the call may run and, when told to deny it, prints Claude's PreToolUse denial,
// whose reason the agent reads in place of the tool's result. It fails open, as every agent hook
// does (hook-run.ts): a daemon it cannot reach allows the call.

const { isString, isRecord } = guards;
const { flag } = hookRun;

const denial = (reason: string): string =>
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  });

const decide = async (args: readonly string[], text: string): Promise<string> => {
  const input: unknown = JSON.parse(text);
  const session = flag(args, '--session');
  const socket = flag(args, '--socket');
  if (!isRecord(input) || !isString(input['tool_name']) || session === '' || socket === '') {
    return '';
  }
  const toolInput = input['tool_input'];
  const path = isRecord(toolInput) ? toolInput['file_path'] : undefined;
  const reply = await mcpControl(socket)({
    type: 'tool.check',
    session,
    tool: input['tool_name'],
    ...(isString(path) ? { path } : {}),
    ...(isString(input['agent_id']) ? { subagent: true } : {}),
  });
  const reason = isRecord(reply) ? reply['deny'] : undefined;
  return isString(reason) ? denial(reason) : '';
};

export const runToolHook = (args: readonly string[]): Promise<void> =>
  hookRun.run((text) => decide(args, text));

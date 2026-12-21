import { guards } from '@flux/protocol';

import { hookRun } from '../hook-run.ts';
import { mcpControl } from '../mcp-control.ts';

// The report gate's Stop hook (ADR 0063 § 4.1): `flux-mcp --stop-hook --session <id> --socket
// <path>`, run by Claude at each stop with the hook input on stdin. A second stop
// (`stop_hook_active`) always passes, so the hook blocks a turn once at most. Otherwise it asks
// the daemon and prints `{"decision":"block","reason":…}` when told to block. It fails open, as
// every agent hook does (hook-run.ts).

const { isString, isRecord } = guards;
const { flag } = hookRun;

const decide = async (args: readonly string[], text: string): Promise<string> => {
  const input: unknown = JSON.parse(text);
  const session = flag(args, '--session');
  const socket = flag(args, '--socket');
  if (!isRecord(input) || input['stop_hook_active'] === true || session === '' || socket === '') {
    return '';
  }
  const reply = await mcpControl(socket)({ type: 'stop.check', session });
  const reason = isRecord(reply) ? reply['block'] : undefined;
  return isString(reason) ? JSON.stringify({ decision: 'block', reason }) : '';
};

export const runStopHook = (args: readonly string[]): Promise<void> =>
  hookRun.run((text) => decide(args, text));

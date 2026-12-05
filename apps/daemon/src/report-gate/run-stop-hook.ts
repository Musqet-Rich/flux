import { guards } from '@flux/protocol';

import { mcpControl } from '../mcp-control.ts';

// The report gate's Stop hook (ADR 0042 § 19): `flux-mcp --stop-hook --session <id> --socket
// <path>`, run by Claude at each stop with the hook input on stdin. A second stop
// (`stop_hook_active`) always passes, so the hook blocks a turn once at most. Otherwise it asks
// the daemon, within 2 seconds, and prints `{"decision":"block","reason":…}` when told to block.
// It fails open: on any error, a slow or unreachable daemon included, it exits 0 with no output,
// so Claude logs no hook failure and the turn ends as it would have without the gate.

const { isString, isRecord } = guards;

const timeoutMs = 2000;

const flag = (args: readonly string[], name: string): string => {
  const at = args.indexOf(name);
  return at === -1 ? '' : (args[at + 1] ?? '');
};

const stdin = (): Promise<string> =>
  new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => {
      data += chunk;
    });
    process.stdin.on('end', () => {
      resolve(data);
    });
    process.stdin.on('error', reject);
  });

const decide = async (args: readonly string[], text: string): Promise<string> => {
  const input: unknown = JSON.parse(text);
  const session = flag(args, '--session');
  const socket = flag(args, '--socket');
  if (!isRecord(input) || input['stop_hook_active'] === true || session === '' || socket === '') {
    return '';
  }
  const last = input['last_assistant_message'];
  // It lists only tasks still running; one that ended is gone from it
  // (fixtures/claude/stop-hook-tasks.hook-input.jsonl), so only the count is read.
  const tasks = input['background_tasks'];
  const reply = await mcpControl(socket)({
    type: 'stop.check',
    session,
    ...(isString(last) ? { tail: last } : {}),
    background: Array.isArray(tasks) && tasks.length > 0,
  });
  const reason = isRecord(reply) ? reply['block'] : undefined;
  return isString(reason) ? JSON.stringify({ decision: 'block', reason }) : '';
};

export const runStopHook = async (args: readonly string[]): Promise<void> => {
  // Claude gone before the reply (a closed pipe) is still a clean exit.
  process.stdout.on('error', () => {
    process.exit(0);
  });
  const late = new Promise<string>((resolve) => {
    setTimeout(() => {
      resolve('');
    }, timeoutMs);
  });
  let out = '';
  try {
    out = await Promise.race([stdin().then((text) => decide(args, text)), late]);
  } catch {
    out = '';
  }
  process.stdout.write(out, () => {
    process.exit(0);
  });
};

// What the agent hooks flux-mcp serves share (the report gate's Stop hook, report-gate/run-stop-hook.ts,
// and the compaction guard's PreToolUse hook, compaction-guard/run-tool-hook.ts): Claude runs one
// per event with the hook input on stdin, and the hook asks the daemon within 2 seconds. It fails
// open: on any error, a slow or unreachable daemon included, it exits 0 with no output, so Claude
// logs no hook failure and goes on as it would have without the hook.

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

// `decide` maps the hook input to what the hook prints ('' for nothing).
const run = async (decide: (text: string) => Promise<string>): Promise<void> => {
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
    out = await Promise.race([stdin().then(decide), late]);
  } catch {
    out = '';
  }
  process.stdout.write(out, () => {
    process.exit(0);
  });
};

export const hookRun: { flag: typeof flag; run: typeof run } = { flag, run };

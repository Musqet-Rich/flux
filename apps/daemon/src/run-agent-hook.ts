import { runToolHook } from './compaction-guard/run-tool-hook.ts';
import { runStopHook } from './report-gate/run-stop-hook.ts';

// flux-mcp started as one of its agent hooks (hook-run.ts): `--stop-hook`, the report gate's
// (ADR 0063 § 4.1), or `--tool-hook`, the compaction guard's (§ 6.5). Null when it was started as
// neither, so it serves MCP instead.
export const runAgentHook = (args: readonly string[]): Promise<void> | null => {
  if (args.includes('--stop-hook')) return runStopHook(args);
  return args.includes('--tool-hook') ? runToolHook(args) : null;
};

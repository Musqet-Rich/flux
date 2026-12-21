import type { Control } from './mcp-control.ts';
import { operatorTools } from './operator-tools.ts';
import { reportTool } from './report-tool.ts';

// The floor tools that follow a session's place in the tree (ADR 0063 § 2), for flux-mcp.ts:
// a managed session (`--managed`, create-mcp-config.ts) gets flux_report; a top-level one gets
// flux_choices and flux_push (operator-tools.ts) instead. Never both.

const listed = (managed: boolean) =>
  managed ? [reportTool.definition] : [...operatorTools.definitions];

// The call for `name` when this session lists it; null when it does not, so the caller answers
// "unknown tool".
const call =
  (control: Control, session: string, managed: boolean) =>
  (name: unknown, args: unknown): Promise<string> | null => {
    if (managed)
      return name === reportTool.definition.name ? reportTool.call(control, session)(args) : null;
    return operatorTools.isName(name) ? operatorTools.call(control, session)(name, args) : null;
  };

export const tierTools: { listed: typeof listed; call: typeof call } = { listed, call };

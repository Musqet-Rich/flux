import type { ReportFields } from '@flux/protocol';
import { guards, reportPayload } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';

// `flux_report` (ADR 0063 § 4): a managed session's one upward call, at every turn end. One
// definition and one call for every harness: flux-mcp.ts serves it to Claude and opencode, and
// pi/flux-pi-extension.ts registers the same name, description and schema. It is listed only for
// a session with a parent (create-mcp-config.ts, the opencode config and the pi spawn decide that
// at each spawn); the daemon checks again at the call (log-report.ts), since a session can be
// moved out of the tree while its agent runs. The report is what wakes the manager, by its typed
// fields alone (routing/wake-rule.ts, ADR 0063 § 5.1), and the description says when.

const { isString, isRecord, isOneOf } = guards;

const definition = {
  name: 'flux_report' as const,
  description:
    'Report to your manager at the end of a turn. `kind`: progress (still working), done (the task is finished), blocked (you cannot go on), question (you need an answer). `needs`: none, manager (your manager must act), or operator (the operator must decide; your manager carries it up). A done, blocked or question report, or any needs other than none, wakes your manager now; plain progress with needs none waits in its digest. End every turn with one report, then stop.',
  inputSchema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: [...reportPayload.kinds] },
      status: { type: 'string', description: 'What you did or found, in a sentence or two.' },
      needs: { type: 'string', enum: [...reportPayload.needs] },
      next: { type: 'string', description: 'Optional: what you do next, or what you wait for.' },
    },
    required: ['kind', 'status', 'needs'],
  },
};

// The agent's arguments, checked here so a bad call is the agent's error, named, before it
// reaches the daemon, by the same rules as the control socket's guard: `status` must say
// something; `next` may be empty or absent.
const parse = (args: unknown): ReportFields => {
  const input = isRecord(args) ? args : {};
  const { kind, status, needs, next } = input;
  if (!isOneOf(kind, reportPayload.kinds)) {
    throw new DaemonError('bad_params', `kind must be one of ${reportPayload.kinds.join(', ')}`);
  }
  if (!isOneOf(needs, reportPayload.needs)) {
    throw new DaemonError('bad_params', `needs must be one of ${reportPayload.needs.join(', ')}`);
  }
  if (!isString(status) || status.trim() === '') {
    throw new DaemonError('bad_params', 'status is required');
  }
  if (next !== undefined && !isString(next)) throw new DaemonError('bad_params', 'next is text');
  return { kind, status, needs, next: next ?? '' };
};

const call =
  (control: Control, session: string) =>
  async (args: unknown): Promise<string> => {
    await control({ type: 'report', session, ...parse(args) });
    return 'Reported.';
  };

export const reportTool: {
  definition: typeof definition;
  parse: typeof parse;
  call: typeof call;
} = { definition, parse, call };

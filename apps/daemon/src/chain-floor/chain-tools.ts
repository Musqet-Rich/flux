import type { ReportMode } from './create-report-store.ts';

// The manager tools' extra parameters for a `chain` manager (ADR 0042 §§ 6, 8), added to the
// schemas only when flux-mcp runs with --chain, so a plain 0025 manager's tool list is unchanged:
// `report` on open, send and broadcast, and `brief` on read. The tool side reads them back here.

interface ToolSchema {
  name: string;
  description: string;
  inputSchema: { type: string; properties: Record<string, unknown>; required?: string[] };
}

const report = (what: string): unknown => ({
  type: 'string',
  enum: ['each', 'batch'],
  description: `How ${what} reports: "each" (the default) wakes you for every done; "batch" lets a done with needs: none wait in a digest until none of the batch is still running. Use batch for parallel work and work queues.`,
});

const added: Record<string, { properties: Record<string, unknown>; note: string }> = {
  flux_session_open: {
    properties: { report: report('the new session') },
    note: ' `report` sets how the new session reports to you by default.',
  },
  flux_session_send: {
    properties: { report: report('the turn this message starts') },
    note: " `report` defaults to the session's own, set when you opened it.",
  },
  flux_session_broadcast: {
    properties: { report: report('each copy') },
    note: ' `report` applies to every copy.',
  },
  flux_session_read: {
    properties: {
      brief: {
        type: 'boolean',
        description: 'true for its last report only (at most 600 characters). Read this first.',
      },
    },
    note: ' With `brief: true`, only its state and last report.',
  },
};

const withChain = <T extends ToolSchema>(tool: T): T => {
  const extra = added[tool.name];
  if (extra === undefined) return tool;
  return {
    ...tool,
    description: `${tool.description}${extra.note}`,
    inputSchema: {
      ...tool.inputSchema,
      properties: { ...tool.inputSchema.properties, ...extra.properties },
    },
  };
};

const listed = <T extends ToolSchema>(tools: T[], chain: boolean): T[] =>
  chain ? tools.map((tool) => withChain(tool)) : tools;

// A tool call's `report`, forwarded only when it is one of the two modes.
const reportOf = (input: Record<string, unknown>): { report?: ReportMode } => {
  const value = input['report'];
  return value === 'each' || value === 'batch' ? { report: value } : {};
};

export const chainTools: { listed: typeof listed; reportOf: typeof reportOf } = {
  listed,
  reportOf,
};

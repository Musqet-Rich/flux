// The manager tools' extra parameter for a `chain` manager (ADR 0042 § 8), added to the schemas
// only when flux-mcp runs with --chain, so a plain 0025 manager's tool list is unchanged: `brief`
// on read. The `report: each | batch` modes on open, send and broadcast are gone (ADR 0063 §
// 5.1): a child's typed report alone decides whether its manager wakes.

interface ToolSchema {
  name: string;
  description: string;
  inputSchema: { type: string; properties: Record<string, unknown>; required?: string[] };
}

const added: Record<string, { properties: Record<string, unknown>; note: string }> = {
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

export const chainTools: { listed: typeof listed } = { listed };

import type { TeamRole } from '@flux/protocol';

import type { AgentTool, ToolAnswer } from '../agent/agent.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { openTool } from './open-tool.ts';
import { readTool } from './read-tool.ts';
import { reportTool } from './report-tool.ts';
import { sendTool } from './send-tool.ts';
import { sendFileTool } from './send-file-tool.ts';
import { updateTool } from './update-tool.ts';
import { worktreeTool } from './worktree-tool.ts';

const tools: readonly FluxTool[] = [
  worktreeTool,
  sendFileTool,
  openTool,
  sendTool,
  readTool,
  updateTool,
  reportTool,
];

const isInput = (input: unknown): input is Readonly<Record<string, unknown>> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

const failed = (text: string): ToolAnswer => ({ text, failed: true });

const list = (sharedFolder: string, role: TeamRole): readonly AgentTool[] =>
  tools
    .filter(({ roles }) => roles?.includes(role) ?? true)
    .map(({ name, about, input }) => ({ name, about: about(sharedFolder), input }));

const call = async (place: ToolPlace, name: string, input: unknown): Promise<ToolAnswer> => {
  const tool = tools.find((one) => one.name === name);
  if (!tool) return failed('Flux has no tool of that name.');
  if (!isInput(input)) return failed('The input has to be an object with the fields of this tool.');
  return tool.use(place, input);
};

// What the card of a role says of them, in their order.
const onCard = (
  role: TeamRole,
  of: readonly Pick<FluxTool, 'onCard' | 'leads'>[] = tools,
): { readonly tools: readonly string[]; readonly canLead: boolean } => {
  if (role === 'ordinary') return { tools: [], canLead: false };
  const said = of.filter(({ onCard: words }) => words?.[role] !== undefined);
  return {
    tools: said.flatMap(({ onCard: words }) => words?.[role] ?? []),
    canLead: said.some(({ leads }) => leads === true),
  };
};

// The tools that Flux gives to the agent of a session: some to all, some only to those of a role.
export const fluxTools = { list, call, onCard };

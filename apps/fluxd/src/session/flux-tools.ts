import type { AgentTool, ToolAnswer } from '../agent/agent.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { sendFileTool } from './send-file-tool.ts';
import { worktreeTool } from './worktree-tool.ts';

const tools: readonly FluxTool[] = [worktreeTool, sendFileTool];

const isInput = (input: unknown): input is Readonly<Record<string, unknown>> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

const failed = (text: string): ToolAnswer => ({ text, failed: true });

const list = (sharedFolder: string): readonly AgentTool[] =>
  tools.map(({ name, about, input }) => ({ name, about: about(sharedFolder), input }));

const call = async (place: ToolPlace, name: string, input: unknown): Promise<ToolAnswer> => {
  const tool = tools.find((one) => one.name === name);
  if (!tool) return failed('Flux has no tool of that name.');
  if (!isInput(input)) return failed('The input has to be an object with the fields of this tool.');
  return tool.use(place, input);
};

// The tools that Flux gives to the agent of every session.
export const fluxTools = { list, call };

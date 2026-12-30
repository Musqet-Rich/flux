import type { FluxTool } from './flux-tool.ts';
import { openTool } from './open-tool.ts';
import { readTool } from './read-tool.ts';
import { reportTool } from './report-tool.ts';
import { sendTool } from './send-tool.ts';
import { updateTool } from './update-tool.ts';

// Those for the sessions of a team, in the order in which a card names them.
export const teamTools: readonly FluxTool[] = [
  openTool,
  sendTool,
  readTool,
  updateTool,
  reportTool,
];

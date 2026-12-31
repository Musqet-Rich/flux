import { oneLine } from './one-line.ts';

// The fields that say most about a tool call, whichever agent it is.
const telling = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description'];
// Flux's own tools, whose names say nothing to a person.
const ownTools: ReadonlyMap<string, string> = new Map([
  ['mcp__flux__flux_worktree', 'Asked for its own worktree'],
  ['mcp__flux__flux_pr', 'Asked Flux about a pull request'],
  ['mcp__flux__flux_push', 'Asked Flux to ring your phone'],
  ['mcp__flux__flux_read', 'Looked at its team'],
]);

// One line for people, such as the command or the file.
export const toolTitle = (tool: string, input: unknown): string => {
  const own = ownTools.get(tool);
  if (own !== undefined) return own;
  const fields = new Map(typeof input === 'object' && input !== null ? Object.entries(input) : []);
  const text = telling
    .map((name): unknown => fields.get(name))
    .filter((value) => typeof value === 'string')
    .find((value) => value.trim() !== '');
  return oneLine(text ?? tool);
};

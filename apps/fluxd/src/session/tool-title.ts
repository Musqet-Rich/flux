// The fields that say most about a tool call, whichever agent it is.
const telling = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description'];
const longest = 200;

// One line for people, such as the command or the file.
export const toolTitle = (tool: string, input: unknown): string => {
  const fields = new Map(typeof input === 'object' && input !== null ? Object.entries(input) : []);
  const text = telling
    .map((name): unknown => fields.get(name))
    .filter((value) => typeof value === 'string')
    .find((value) => value.trim() !== '');
  const [line = tool] = (text ?? tool).trim().split('\n');
  return Array.from(line).slice(0, longest).join('');
};

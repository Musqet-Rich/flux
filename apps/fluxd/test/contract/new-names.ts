// The installed program holds its names for signing in, and for where it connects, as one long
// text without anything between them. Where it begins and ends:
const first = ['AGENT_PROXY_AUTH_TOKEN', 'ANTHROPIC_API_KEY'].join('');
const last = 'CLAUDE_CODE_USE_VERTEX';

// The names in the program that are not among `known`. Undefined when the list is not where it
// was, so that nobody takes that for "nothing new".
export const newNames = (program: string, known: readonly string[]): string[] | undefined => {
  const from = program.indexOf(first);
  const to = program.indexOf(last, from);
  if (from === -1 || to === -1) return undefined;
  // The longest first, as some names begin with, or hold, another one.
  const longestFirst = known.toSorted((one, other) => other.length - one.length);
  let list = program.slice(from, to + last.length);
  for (const name of longestFirst) list = list.replaceAll(name, '\n');
  return list.split('\n').filter((name) => name !== '');
};

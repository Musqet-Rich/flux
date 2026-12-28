const longest = 200;

// The first line of a text from an agent, and not too much of it, to stand in a list.
export const oneLine = (text: string): string => {
  const [line = ''] = text.trim().split('\n');
  return Array.from(line).slice(0, longest).join('');
};

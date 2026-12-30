const long = 'Take a long while';
const give = 'Give me the long one';

// What the shared checks say to an agent, and what it answers.
export const benchWords = {
  long,
  give,
  // What is before it can be the instructions for all agents.
  isLong: (text: string): boolean => text.endsWith(long),
  isGive: (text: string): boolean => text.endsWith(give),
  // What `flux_send_file` is called with.
  given: { path: 'src/long.txt', note: 'A long one' },
  answer: (messages: readonly string[]): string =>
    messages.some((text) => text.includes('question'))
      ? 'There are two ways. Which one shall I take?'
      : `Here is an answer to ${String(messages.length)}.`,
};

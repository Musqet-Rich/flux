import type { Terminal } from './terminal.ts';

// Whole words only, as one key is soon hit by mistake. `false` too if the terminal is gone.
export const askYesNo = async (terminal: Terminal, question: string): Promise<boolean> => {
  const answer = await terminal.ask(`${question} (yes/no) `);
  const word = answer?.trim().toLowerCase();
  if (word === undefined || word === 'no') return false;
  return word === 'yes' || askYesNo(terminal, 'Type yes or no.');
};

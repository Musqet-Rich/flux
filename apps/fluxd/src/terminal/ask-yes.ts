import type { Terminal } from './terminal.ts';

// For what cannot be undone: only the whole word is a yes, and it is asked once. Anything else is a no, also an
// empty line and a terminal that is gone.
export const askYes = async (terminal: Terminal, question: string): Promise<boolean> =>
  (await terminal.ask(`${question} `))?.trim() === 'yes';

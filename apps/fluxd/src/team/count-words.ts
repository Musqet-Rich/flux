import type { Reader } from './reader.ts';

// How a manager's reports stand. `all`: how many are new to it.
export const countWords = ({ counts }: Reader, all: number, shown: number): string => {
  const told = `Reports that are new to you: ${String(all)}, of which ${String(shown)} are shown.`;
  if (shown === 0) return told;
  return counts
    ? `${told} Those count as given to you once this turn of yours has ended.`
    : `${told} They still wait for the main agent, as only what that reads itself counts.`;
};

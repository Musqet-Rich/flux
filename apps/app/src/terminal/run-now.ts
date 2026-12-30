import type { TerminalRun, TerminalView } from './terminals.ts';

// The one that is under way, of which there is one at most.
export const runNow = ({ runs }: Pick<TerminalView, 'runs'>): TerminalRun | undefined =>
  runs.find(({ state }) => state === 'asked' || state === 'runs');

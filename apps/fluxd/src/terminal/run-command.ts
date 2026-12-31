import { dataFolder } from '../data-folder.ts';
import type { AtTerminal } from './data-command.ts';
import { dataCommand } from './data-command.ts';
import { terminalClient } from './terminal-client.ts';
import { terminalCommand } from './terminal-command.ts';

// Does what was typed behind `fluxd`: for the data folder here, and all else by the fluxd that runs. Gives
// the exit code, or nothing if it is no command.
export const runCommand = async (
  args: readonly string[],
  at: AtTerminal,
): Promise<number | undefined> => {
  const ofData = dataCommand.read(args);
  if (ofData !== undefined) {
    dataCommand.run(ofData, at);
    return 0;
  }
  if (terminalCommand(args) === undefined) return undefined;
  return terminalClient(dataFolder(at.env, at.home), args, {
    input: process.stdin,
    isPerson: process.stdin.isTTY && process.stdout.isTTY,
    print: at.print,
    complain: at.warn,
  });
};

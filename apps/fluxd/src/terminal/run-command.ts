import { dataFolder } from '../data-folder.ts';
import { removeHere } from '../remove/remove-here.ts';
import { installedProgram } from '../service/installed-program.ts';
import { launchd, type Launchd } from '../service/launchd.ts';
import { serviceCommand } from '../service/service-command.ts';
import { StartError } from '../start-error.ts';
import { aboutBack } from '../update/about-back.ts';
import type { AtTerminal } from './data-command.ts';
import { dataCommand } from './data-command.ts';
import { terminalClient } from './terminal-client.ts';
import { terminalCommand } from './terminal-command.ts';

// launchd has the services of a Mac, and each user has their own.
const launchdHere = (): Launchd => {
  const uid = process.getuid?.() ?? 0;
  if (process.platform !== 'darwin') {
    throw new StartError('fluxd can be a service only on a Mac so far.');
  }
  if (uid === 0)
    throw new StartError('the service is yours and not of root. Type it without sudo.');
  return launchd(uid, '/bin/launchctl');
};

// Does what was typed behind `fluxd`: for the data folder and the service here, and all else by the fluxd
// that runs. Gives the exit code, or nothing if it is no command.
export const runCommand = async (
  args: readonly string[],
  at: AtTerminal,
): Promise<number | undefined> => {
  const ofData = dataCommand.read(args);
  if (ofData !== undefined) {
    dataCommand.run(ofData, at);
    return 0;
  }
  if (args.join(' ') === 'remove') return removeHere(at, false);
  if (args.join(' ') === 'remove --with-data') return removeHere(at, true);
  const ofService = serviceCommand.read(args);
  if (ofService !== undefined) {
    const program = installedProgram(import.meta.filename);
    return serviceCommand.run(ofService, program, { ...at, launchd: launchdHere() });
  }
  if (args.join(' ') === 'update about-back') {
    // Only the starter asks this, so it is not among the commands that are shown.
    at.print(await aboutBack(at));
    return 0;
  }
  const command = terminalCommand(args);
  if (command === undefined) return undefined;
  if (command.type === 'update' && (at.env['FLUXD_SESSION'] ?? '') !== '') {
    throw new StartError('an agent cannot update fluxd. Type this in a terminal of your own.');
  }
  return terminalClient(dataFolder(at.env, at.home), args, {
    input: process.stdin,
    isPerson: process.stdin.isTTY && process.stdout.isTTY,
    print: at.print,
    complain: at.warn,
  });
};

import { buildStamp, protocolVersion } from '@flux/protocol';
import { homedir } from 'node:os';
import { inspect } from 'node:util';

import { agentsHere } from './agents-here.ts';
import { computerName } from './computer-name.ts';
import { printTrouble } from './service/print-trouble.ts';
import { type BoxOptions, startBox } from './start-box.ts';
import { StartError } from './start-error.ts';
import { runCommand } from './terminal/run-command.ts';
import { versionLine } from './version-line.ts';

// Entry point. Without a word behind it, it is this box and runs until it is told to stop. With one
// it is a command for the fluxd that runs. Only `--version` needs none, and touches no data. `service
// run` is this box too, as the service has it.

const usage = `fluxd                       run this box
fluxd pair                  let in another device
fluxd pair box              let in another machine that holds everything
fluxd pair limited          let in another machine that gets only what it works on
fluxd members               show all members
fluxd members <id>          show one, with all who let it in or say that it was removed
fluxd members remove <id>   remove one for good
fluxd relay                 show the relay, and the setting for it
fluxd relay set <address>   set it, for all boxes
fluxd relay clear           clear the setting
fluxd data                  show the data folder, and what was set aside from it
fluxd data aside            set this box aside and begin as a new one, while fluxd is stopped
fluxd data back [name]      put back the last one that was set aside, or the one of this name
fluxd service install       run this box as a service from now on (macOS)
fluxd service status        show how the service does, and what it does not find
fluxd service remove        end the service and take it away; the data stays
fluxd update --back         go back to the version before (an installed fluxd only)
fluxd --version             say which one this is`;

const isService = process.argv.slice(2).join(' ') === 'service run';

const warn = (sentence: string): void => {
  printTrouble(`fluxd: ${sentence}`, isService);
};

const print = (text: string): void => {
  process.stdout.write(text);
};

const runBox = async (): Promise<void> => {
  const told = Promise.withResolvers<void>();
  const stop = (): void => {
    told.resolve();
  };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  const runs: BoxOptions['runs'] = (folder, env) => agentsHere({ folder, env, warn });
  const box = await startBox({
    env: process.env,
    home: homedir(),
    name: computerName,
    warn,
    fault: (error) => {
      printTrouble(inspect(error), isService);
    },
    runs,
  });
  console.log(`fluxd, protocol ${protocolVersion}, data folder ${box.folder}`);
  await told.promise;
  await box.close();
};

const args = process.argv.slice(2);
try {
  if (args.length === 0 || isService) {
    await runBox();
  } else if (args.length === 1 && args[0] === '--version') {
    console.log(versionLine(buildStamp));
  } else {
    const code = await runCommand(args, { env: process.env, home: homedir(), print, warn });
    if (code === undefined) console.error(usage);
    process.exitCode = code ?? 2;
  }
} catch (error) {
  if (!(error instanceof StartError)) throw error;
  warn(error.message);
  process.exitCode = 1;
}

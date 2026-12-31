import { buildStamp, protocolVersion } from '@flux/protocol';
import { homedir } from 'node:os';

import { agentsHere } from './agents-here.ts';
import { computerName } from './computer-name.ts';
import { dataFolder } from './data-folder.ts';
import { type BoxOptions, startBox } from './start-box.ts';
import { StartError } from './start-error.ts';
import { terminalClient } from './terminal/terminal-client.ts';
import { terminalCommand } from './terminal/terminal-command.ts';
import { versionLine } from './version-line.ts';

// Entry point. Without a word behind it, it is this box and runs until it is told to stop. With one
// it is a command for the fluxd that runs. Only `--version` needs none, and touches no data.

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
fluxd --version             say which one this is`;

const warn = (sentence: string): void => {
  console.error(`fluxd: ${sentence}`);
};

const runBox = async (): Promise<void> => {
  const told = Promise.withResolvers<void>();
  const stop = (): void => {
    told.resolve();
  };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  const { env } = process;
  const runs: BoxOptions['runs'] = (folder) => agentsHere({ folder, env, warn });
  const box = await startBox({
    env,
    home: homedir(),
    name: computerName,
    warn,
    fault: console.error,
    runs,
  });
  console.log(`fluxd, protocol ${protocolVersion}, data folder ${box.folder}`);
  await told.promise;
  await box.close();
};

const runCommand = (args: readonly string[]): Promise<number> =>
  terminalClient(dataFolder(process.env, homedir()), args, {
    input: process.stdin,
    isPerson: process.stdin.isTTY && process.stdout.isTTY,
    print: (text) => {
      process.stdout.write(text);
    },
    complain: warn,
  });

const args = process.argv.slice(2);
try {
  if (args.length === 0) {
    await runBox();
  } else if (args.length === 1 && args[0] === '--version') {
    console.log(versionLine(buildStamp));
  } else if (terminalCommand(args) === undefined) {
    console.error(usage);
    process.exitCode = 2;
  } else {
    process.exitCode = await runCommand(args);
  }
} catch (error) {
  if (!(error instanceof StartError)) throw error;
  warn(error.message);
  process.exitCode = 1;
}

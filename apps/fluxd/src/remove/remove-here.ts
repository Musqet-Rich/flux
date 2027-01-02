import { type InstalledProgram, installedProgram } from '../service/installed-program.ts';
import { launchd } from '../service/launchd.ts';
import type { AtTerminal } from '../terminal/data-command.ts';
import { askAtWork } from './ask-at-work.ts';
import { askForGood } from './ask-for-good.ts';
import { askHere } from './ask-here.ts';
import { endAgents } from './end-agents.ts';
import { removeFluxd } from './remove-fluxd.ts';
import { systemdToRemove } from './systemd-to-remove.ts';

const program = (): InstalledProgram | undefined => installedProgram(import.meta.filename);

// `fluxd remove` as it is typed at a terminal of this machine. Gives the exit code.
// `isWithData`: as `fluxd remove --with-data`.
export const removeHere = (
  { env, home, print, platform }: AtTerminal,
  isWithData: boolean,
): Promise<number> => {
  const { stdin: input, stdout: output } = process;
  const uid = process.getuid?.();
  const isMac = (platform ?? process.platform) === 'darwin';
  const onMac = isMac && uid !== undefined ? launchd(uid, '/bin/launchctl') : undefined;
  const isPerson = input.isTTY && output.isTTY;
  return removeFluxd({
    env,
    home,
    uid,
    print,
    program,
    launchd: isMac ? onMac : systemdToRemove({ uid, home, starter: program()?.starter }),
    isWithData,
    ask: isPerson ? (question) => askHere({ input, output }, question) : undefined,
    askForGood: isPerson ? (question) => askForGood({ input, output }, question) : undefined,
    atWork: askAtWork,
    endAgents,
  });
};

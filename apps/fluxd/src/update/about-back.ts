import { rcFormat } from '@flux/protocol';

import { aside } from '../aside/aside.ts';
import { asideFolders } from '../aside/aside-folders.ts';
import { dataFormat } from '../aside/data-format.ts';
import { moveMark } from '../aside/move-mark.ts';
import { type InstalledProgram, installedProgram } from '../service/installed-program.ts';
import { aboutService } from './about-service.ts';
import { dataOfProgram } from './data-of-program.ts';
import { membersAside } from './members-aside.ts';

export interface AboutBack {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  // The file that runs, and its `rcFormat`. Only a test gives them.
  readonly file?: string;
  readonly own?: number;
}

const again = 'one that was removed since may be in again';

const listOf = async (path: string): Promise<string> => {
  try {
    const list = await membersAside(path);
    return `These are its members, as they were then. Look through them, as ${again}:\n${list}To remove one for good, once fluxd runs: fluxd members remove <id>\n`;
  } catch {
    return `Who its members are cannot be read now. Look at them once fluxd runs, as ${again}: fluxd members\n`;
  }
};

// What becomes of the data once the operator goes back to this version, if anything does.
const ofData = async (
  program: InstalledProgram | undefined,
  { env, home, own = rcFormat }: AboutBack,
): Promise<string> => {
  const folder = program && dataOfProgram(program, env, home);
  if (folder === undefined) return '';
  if (moveMark.isThere(folder)) {
    return `The data in ${folder} was being moved when that was cut off. The next start goes on with it, and says what became of it. If a box from before comes back with that, ${again}: fluxd members\n`;
  }
  const format = dataFormat.read(folder) ?? dataFormat.left(folder) ?? own;
  if (format <= own) return '';
  const last = aside.last(folder, own);
  if (last !== undefined) {
    return `The data in ${folder} is of the later version, and this one cannot read it. So its next start puts back the box that is set aside in ${last.path}. The later data is set aside then, and none of it is deleted.\n${await listOf(last.path)}`;
  }
  if (dataFormat.read(folder) === undefined && asideFolders.all(folder).length === 0) return '';
  return `This version does NOT start on the data in ${folder}: that is of the later version, and nothing that this one can read was set aside from it. To begin as a new box, with that data kept beside it: fluxd data aside\n`;
};

// What there is to know for whoever goes back to this version: of the data, and of the service on Linux. The
// starter asks for it ahead of the switch and prints it after that (`starter.sh`), so it is about the next
// start. Changes nothing.
export const aboutBack = async (at: AboutBack): Promise<string> => {
  const program = installedProgram(at.file ?? import.meta.filename);
  return `${await ofData(program, at)}${aboutService(program?.starter, at.home)}`;
};

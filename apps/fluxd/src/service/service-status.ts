import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { dataFolder } from '../data-folder.ts';
import type { AtService } from './at-service.ts';
import { foundPrograms } from './found-programs.ts';
import { installedProgram } from './installed-program.ts';
import { outputFile } from './output-file.ts';
import { ownService } from './own-service.ts';
import type { ServiceManager, ServiceState } from './service-manager.ts';

const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const stateLine = (
  name: ServiceManager['name'],
  state: ServiceState | undefined,
  isOwn: boolean,
): string => {
  if (state === undefined) {
    const way = isOwn ? ' To start it: fluxd service install' : '';
    return `The service is installed, but ${name} does not run it.${way}`;
  }
  if (state.pid !== undefined) return `The service runs, as process ${String(state.pid)}.`;
  const last =
    state.lastExit === undefined ? '' : ` It ended the last time with ${state.lastExit}.`;
  return `The service is down at the moment, and ${name} starts it again within seconds.${last}`;
};

const versionLines = (starter: string): string => {
  // Any version will do for the question which folder it is.
  const program = installedProgram(join(starter, '..', 'versions', 'any', 'fluxd.mjs'));
  if (program === undefined)
    return `${starter} is GONE, so nothing can start. Install fluxd again.\n`;
  const { current, before } = program.inForce;
  if (current === undefined) return 'No version is in force. Install fluxd again.\n';
  const back = before === undefined ? '' : `, and ${before.version} can be gone back to`;
  const isThere = existsSync(join(program.folder, 'versions', current.version, 'fluxd.mjs'));
  const gone = isThere ? '' : '. Its files are GONE. Install fluxd again';
  return `Version ${current.version} is in force${back}${gone}.\n`;
};

// Says how the service does and what it does not find any more. Gives the exit code: 0 only if it runs
// and finds its Node.
export const serviceStatus = (at: AtService, starter?: string): number => {
  const { home, print, launchd } = at;
  const { file, settings, state, trouble } = ownService(at, starter);
  if (settings === undefined) {
    print(
      trouble === undefined
        ? 'The service is not installed. To install it: fluxd service install\n'
        : `${sentence(trouble)}\n`,
    );
    return 1;
  }
  print(`${stateLine(launchd.name, state, trouble === undefined)}\n`);
  if (trouble !== undefined) {
    print(`${sentence(trouble)}\n`);
    return 1;
  }
  if (settings.isChanged) print(`${file} was changed since fluxd wrote it.\n`);
  const worry = launchd.worry?.();
  if (worry !== undefined) print(`${sentence(worry)}\n`);
  const data = dataFolder(settings.env, home);
  const found = foundPrograms(settings.starter, settings);
  print(versionLines(settings.starter));
  print(`The data folder is ${data}${existsSync(data) ? '' : ', which is GONE'}.\n`);
  print(`What it says goes to ${join(data, outputFile.name)}.\n${foundPrograms.lines(found)}`);
  return state?.pid !== undefined && typeof found.node === 'string' ? 0 : 1;
};

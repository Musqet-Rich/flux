import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { writeWhole } from '../aside/write-whole.ts';
import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import type { AtService } from './at-service.ts';
import { foundPrograms } from './found-programs.ts';
import { lookBeforeInstall, type ToInstall } from './look-before-install.ts';
import { outputFile } from './output-file.ts';

const taken = new Set(['FLUXD_DATA', 'FLUXD_REPOS']);
const notTaken = (env: NodeJS.ProcessEnv): string[] =>
  Object.keys(env)
    .filter((name) => name.startsWith('FLUXD_') && !taken.has(name) && env[name] !== '')
    .toSorted();

const tellRest = ({ kept, left }: ToInstall, { env, warn }: AtService): void => {
  for (const [name, value] of Object.entries(kept)) {
    warn(`${name} is not set here and stays ${value}, as the service had it.`);
  }
  for (const { folder, why } of left) {
    warn(`${folder === '' ? 'an empty part' : folder} of the PATH is left out, as ${why}.`);
  }
  if (left.some(({ folder }) => folder.startsWith('/'))) {
    warn(
      'if the service needs a program from there, put a link to the program itself into a folder of the PATH that stays, such as ~/.local/bin.',
    );
  }
  for (const name of notTaken(env)) {
    warn(`the service does not get ${name}, which is set here.`);
  }
};

const write = (file: string, text: string): void => {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeWhole(file, text);
    chmodSync(file, 0o600);
  } catch (error) {
    throw new StartError(
      `${file} could not be written (${errorCode(error) ?? 'unknown error'}), so fluxd does not run as a service now. To try again: fluxd service install`,
    );
  }
};

// Writes the file of the service and has launchd or systemd start it, also in place of one that is there already.
export const installService = async (starter: string, at: AtService): Promise<void> => {
  const { print, launchd } = at;
  const all = lookBeforeInstall(starter, at);
  const { now, data, settings } = all;
  const text = launchd.file.write(settings);
  const found = foundPrograms(starter, settings);
  if (typeof found.node !== 'string') {
    throw new StartError(
      'the service would find no Node that is new enough on this PATH, so nothing was changed.',
    );
  }

  if (now.state !== undefined) {
    print('The service is started again, so the turns that run now end.\n');
    await launchd.stop();
  }
  write(now.file, text);
  await launchd.start(now.file);

  print(`fluxd runs as a service now. ${launchd.starts()}
The data folder is ${data}. What it says goes to ${join(data, outputFile.name)}.
${foundPrograms.lines(found)}`);
  tellRest(all, at);
  const worry = launchd.worry?.();
  if (worry !== undefined) at.warn(worry);
};

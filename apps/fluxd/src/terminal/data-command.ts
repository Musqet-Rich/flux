import { existsSync, realpathSync } from 'node:fs';

import { aside } from '../aside/aside.ts';
import { asideFolders } from '../aside/aside-folders.ts';
import { moveMark } from '../aside/move-mark.ts';
import { dataFolder } from '../data-folder.ts';
import { openDataFolder } from '../open-data-folder.ts';
import { unitFile } from '../service/unit-file.ts';

// The commands for the data folder itself. Unlike the others they are done here and not by the fluxd
// that runs, as none may run on the folder.
export type DataCommand =
  | { type: 'show' }
  | { type: 'aside' }
  // The one of this name, or else the last one.
  | { type: 'back'; name?: string };

// Nothing if it is none.
const read = ([first, second, third, ...more]: readonly string[]): DataCommand | undefined => {
  if (first !== 'data' || more.length > 0) return undefined;
  if (second === undefined) return { type: 'show' };
  if (second === 'aside' && third === undefined) return { type: 'aside' };
  if (second !== 'back') return undefined;
  return third === undefined ? { type: 'back' } : { type: 'back', name: third };
};

export interface AtTerminal {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly print: (text: string) => void;
  // That of this machine, unless a test says another one.
  readonly platform?: NodeJS.Platform;
  readonly warn: (sentence: string) => void;
}

const show = (folder: string): string => {
  const all = existsSync(folder) ? asideFolders.all(folder) : [];
  const lines = all.map(({ name }) => `  ${name}\n`);
  return [
    `The data folder is ${folder}.\n`,
    ...(moveMark.isThere(folder)
      ? ['Its data was being moved when that was cut off. The next start goes on with it.\n']
      : []),
    ...(lines.length === 0
      ? ['Nothing was set aside from it.\n']
      : ['Set aside beside it, the last one first:\n', ...lines]),
  ].join('');
};

// Whoever has the service starts it again if it was only stopped. On Linux not everybody has one.
const wayBackOf = (
  { env, home, platform }: Pick<AtTerminal, 'env' | 'home' | 'platform'>,
  folder: string,
): string =>
  [
    'To go back, stop fluxd and type: fluxd data back',
    ...(platform === 'darwin' || existsSync(unitFile.pathIn(home))
      ? [
          'If it runs as a service, type these instead, one after the other:',
          '  fluxd service remove',
          '  fluxd data back',
          '  fluxd service install',
        ]
      : []),
    ...((env['FLUXD_DATA'] ?? '') === ''
      ? []
      : [`Set FLUXD_DATA to ${folder} in that terminal first.`]),
    '',
  ].join('\n');

// `isDone`: a move that had been cut off was brought to its end just now, which was told already.
const setAside = (folder: string, isDone: boolean, wayBack: string): string => {
  const path = aside.set(folder);
  if (path === undefined) {
    return isDone
      ? `There is no other box in ${folder}, so nothing more was moved.\n`
      : `There is no box in ${folder}, so nothing was set aside.\n`;
  }
  return `Set aside in ${path}. Only the worktrees and the shared files are still in ${folder}.
fluxd starts there as a new box, and your devices have to be paired again.
If the old fluxd was killed, its agents may still run. The new box does not know them, so end them yourself.
${wayBack}`;
};

const putBack = (folder: string, name: string | undefined): string => {
  const { from, aside: path } = aside.putBack(folder, name);
  const now = path === undefined ? '' : `What was there until now is set aside in ${path}.\n`;
  return `The box from ${from} is back in ${folder}.
${now}Its devices are as they were then: one that was removed since is a member again. \`fluxd members\` shows them.
`;
};

// Throws a StartError if it cannot be done.
const run = (
  command: DataCommand,
  { env, home, print, warn, platform = process.platform }: AtTerminal,
): void => {
  const asked = dataFolder(env, home);
  // Nothing is made only to find that there is nothing.
  if (command.type === 'show' || (command.type === 'aside' && !existsSync(asked))) {
    print(show(existsSync(asked) ? realpathSync.native(asked) : asked));
    return;
  }
  const wasMoving = moveMark.isThere(asked);
  const folder = openDataFolder(env, home, warn, command.type === 'back');
  print(
    command.type === 'aside'
      ? setAside(folder, wasMoving, wayBackOf({ env, home, platform }, folder))
      : putBack(folder, command.name),
  );
};

export const dataCommand: { read: typeof read; run: typeof run } = { read, run };

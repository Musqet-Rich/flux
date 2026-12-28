import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openBox } from '../src/open-box.ts';
import { openDataFolder } from '../src/open-data-folder.ts';
import { person } from './people.ts';

const program = fileURLToPath(new URL('start-with-trouble.ts', import.meta.url));

export interface Ended {
  signal: string | null;
  lines: string[];
  // What it said was done and is not there after the next start, or is no more after another.
  untrue: string[];
}

const run = (args: readonly string[]): Promise<Pick<Ended, 'signal' | 'lines'>> =>
  new Promise((resolve) => {
    const child = execFile(process.execPath, [program, ...args], (_error, stdout) => {
      resolve({ signal: child.signalCode, lines: stdout.split('\n').filter(Boolean) });
    });
  });

// Starts a box in `folder` that gets into trouble at a step on the disk, and then two more times
// without.
export const troubledStart = async (
  folder: string,
  step: number,
  trouble: 'kill' | 'full',
): Promise<Ended> => {
  const [keep, drop] = [await person(), await person()];
  const { signal, lines } = await run([folder, `${step}`, trouble, keep.key, drop.key]);
  // As the program does: it refuses a folder that it does not take for its own.
  const box = await openBox(openDataFolder({ FLUXD_DATA: folder }, join(folder, 'home')));
  const now = new Set([box.id]);
  if (box.members.standing(keep.id) === 'served') now.add('added');
  if (box.members.standing(drop.id) === 'removed') now.add('removed');
  box.close();
  const again = await openBox(folder);
  again.close();
  // The key is where it belongs, too.
  if (again.id !== box.id || !existsSync(join(folder, 'key'))) now.clear();
  const said = lines.filter((line) => !line.startsWith('error '));
  const untrue = [box.id, ...said].filter((line) => !now.has(line));
  return { signal, lines, untrue };
};

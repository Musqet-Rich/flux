import { lstatSync, statSync, type Stats } from 'node:fs';
import { join } from 'node:path';

import type { Places } from './places-in.ts';
import { quoted } from './quoted.ts';

// A PATH can name folders that this user may not look into. What cannot be looked at counts as not there,
// as it does for a shell.
const found = (look: typeof lstatSync, path: string): Stats | undefined => {
  try {
    return look(path, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
};

const isSameFolder = (one: string, other: string): boolean => {
  const [a, b] = [one, other].map((path) => found(statSync, path));
  return a !== undefined && b !== undefined && a.ino === b.ino && a.dev === b.dev;
};

export interface Command {
  // What to type for fluxd in this terminal.
  readonly name: string;
  // What the person has to know of it, a line each.
  readonly lines: readonly string[];
}

// How fluxd is typed, by the PATH of the terminal. No file of a shell is changed.
export const commandHere = ({ bin, link }: Places, path: string): Command => {
  const folders = path.split(':').filter((folder) => folder.startsWith('/'));
  const at = folders.findIndex((folder) => isSameFolder(folder, bin));
  const before = at === -1 ? folders : folders.slice(0, at);
  const other = before
    .map((folder) => join(folder, 'fluxd'))
    .find((file) => found(lstatSync, file) !== undefined);
  return {
    name: at === -1 || other !== undefined ? quoted(link) : 'fluxd',
    lines: [
      ...(at === -1
        ? [
            `${bin} is not on your PATH. To have the command fluxd in each new terminal, add this line to the file that your shell reads at its start:`,
            '  export PATH="$HOME/.local/bin:$PATH"',
          ]
        : []),
      ...(other === undefined
        ? []
        : [`There is another fluxd on your PATH, which comes first: ${other}`]),
    ],
  };
};

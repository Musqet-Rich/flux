import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

// All that is in a file or folder: names, modes, links and what the files hold.
export const textOf = (path: string): string => {
  const found = lstatSync(path);
  const inIt = (): string => {
    if (found.isSymbolicLink()) return readlinkSync(path);
    if (!found.isDirectory()) return readFileSync(path, 'utf8');
    return readdirSync(path)
      .toSorted()
      .map((name) => `${name} ${textOf(join(path, name))}`)
      .join('\n');
  };
  return `${String(found.mode)} ${inIt()}`;
};

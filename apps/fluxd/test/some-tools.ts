import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

const tools = ['mktemp', 'rm', 'cat', 'sh', 'git'];

// A new folder with links to the few programs of this machine that a script may find on its PATH.
export const someTools = (folder: string): void => {
  mkdirSync(folder);
  for (const tool of tools) {
    const found = ['/usr/bin', '/bin']
      .map((bin) => join(bin, tool))
      .find((file) => existsSync(file));
    if (found !== undefined) symlinkSync(found, join(folder, tool));
  }
};

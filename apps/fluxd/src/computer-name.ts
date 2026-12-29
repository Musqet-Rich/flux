import { hostname } from 'node:os';

import { askProgram } from './agent/claude/ask-program.ts';
import { shownName } from './members/shown-name.ts';

export interface AskComputer {
  platform: NodeJS.Platform;
  host: () => string;
  // Says the name that a person gave to a Mac.
  scutil: string;
}

const ours: AskComputer = {
  platform: process.platform,
  host: hostname,
  scutil: '/usr/sbin/scutil',
};

// As much as fits into a `box.info`, with no character cut in two.
const fits = (name: string): string =>
  name
    .slice(0, 300)
    .replace(/[\uD800-\uDBFF]$/u, '')
    .trim();

// Node's own way throws if the computer does not say.
const inNetwork = (host: () => string): string | undefined => {
  try {
    return shownName(host().replace(/\.local\.?$/iu, ''));
  } catch {
    return undefined;
  }
};

// What this computer is called, for a list of boxes: on a Mac the name in its settings, elsewhere
// the one it has in the network. Nothing if it has none that can be shown. Never rejects.
export const computerName = async ({ platform, host, scutil }: AskComputer = ours): Promise<
  string | undefined
> => {
  if (platform === 'darwin') {
    const { output, ended } = await askProgram(scutil, ['--get', 'ComputerName'], {
      withinMs: 1000,
    });
    const friendly = shownName(output);
    if (ended && friendly !== undefined) return fits(friendly);
  }
  const name = inNetwork(host);
  return name === undefined ? undefined : fits(name);
};

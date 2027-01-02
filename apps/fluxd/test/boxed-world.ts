import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { installWorld, type InstallWorld, version } from './install-world.ts';
import { listHead } from './list-head.ts';
import type { OnFinished } from './temp-folder.ts';

// Where fluxd is to be installed and a box is there already. A file without text is left out. `fluxd` is
// the program that is published, or else one that only notes what it is asked to do.
export const boxedWorld = async (
  installer: string,
  fluxd?: string,
  files: Readonly<Record<string, string>> = {},
  onFinished?: OnFinished,
): Promise<InstallWorld> => {
  const world = await installWorld(installer, onFinished);
  if (fluxd !== undefined) world.publish(version, fluxd);
  mkdirSync(world.data, { mode: 0o700 });
  const all = {
    key: `{"id":"${'a'.repeat(22)}"}`,
    'members.db': listHead,
    'data-format': '1\n',
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    if (text !== '') writeFileSync(join(world.data, name), text);
  }
  return world;
};

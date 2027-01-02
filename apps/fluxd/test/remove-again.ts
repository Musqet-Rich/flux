import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';

import type { DataWorld } from './data-world.ts';
import type { Removal } from './remove-world.ts';

// Types `fluxd remove --with-data` once more after it was cut off. Without a key there is no box any more, and
// then it says to type the one without the data, which this does.
export const removeAgain = async (world: DataWorld): Promise<Removal> => {
  if (existsSync(join(world.data, 'key'))) return world.removeData();
  await expect(world.removeData()).rejects.toThrow(
    `there is no box of fluxd's in ${world.data}, so nothing in it is deleted. Nothing was changed. To take away only fluxd itself, type: fluxd remove`,
  );
  return world.remove();
};

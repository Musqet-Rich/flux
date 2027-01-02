import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { placesIn } from '../src/install/places-in.ts';
import { takeFolders } from '../src/remove/take-folders.ts';
import { takeProgram } from '../src/remove/take-program.ts';
import { endService } from '../src/service/end-service.ts';
import { serviceFile } from '../src/service/service-file.ts';
import { onlyTemp } from './only-temp.ts';
import { tempFolder } from './temp-folder.ts';

// The places of `only-temp.ts` that take the program and the service away.

const { sorry } = onlyTemp;

// In the second home folder, which is in the temp folder, links on the way lead out of it.
const homes: readonly [string, () => Promise<string>][] = [
  ['elsewhere', () => Promise.resolve('/flux-no-such-folder')],
  [
    'with links out of the temp folder',
    async () => {
      const home = await tempFolder();
      for (const name of ['.local', 'Library']) symlinkSync('/usr', join(home, name));
      return home;
    },
  ],
];

test.each(homes)('in a home folder %s each of them stops', async (_, make) => {
  const home = await make();
  const places = placesIn(home);
  const [letGo, stop] = [vi.fn<() => void>(), vi.fn<() => Promise<void>>()];
  expect(() => takeProgram(places, join(home, 'data'))).toThrow(sorry);
  expect(() => takeFolders(places, [], letGo)).toThrow(sorry);
  const launchd = {
    service: '',
    state: () => ({}),
    start: () => Promise.resolve(),
    stop,
  };
  const service = { file: serviceFile.pathIn(home), state: { state: 'running' } };
  await expect(endService(service, launchd)).rejects.toThrow(sorry);
  expect(letGo).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
});

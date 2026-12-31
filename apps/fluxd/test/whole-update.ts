import { join } from 'node:path';

import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { UpdateHere } from '../src/update/box-updates.ts';
import type { FromElsewhere } from '../src/update/find-release.ts';
import { updateHere } from '../src/update/update-here.ts';
import { tempFolder } from './temp-folder.ts';
import { type UpdatableFluxd, updatableFluxd } from './updatable-fluxd.ts';
import { type UpdatingBox, updatingBox } from './updating-box.ts';

export interface WholeUpdate {
  readonly box: UpdatingBox;
  readonly fluxd: UpdatableFluxd;
  readonly here: UpdateHere;
}

// A box whose fluxd is installed as rc.2, with nothing by hand but GitHub and the end of fluxd.
export const wholeUpdate = async (
  isService = true,
  limits: FromElsewhere['limits'] = {},
): Promise<WholeUpdate> => {
  const fluxd = await updatableFluxd();
  const { installed, github, versions } = fluxd;
  const { source, keys } = github;
  const running = '3.0.0-rc.2';
  const box = await updatingBox(
    await tempFolder(),
    scriptedAgent(() => []),
  );
  const here = updateHere({
    env: { HOME: installed.home, PATH: join(installed.home, 'bin') },
    isService,
    restart: () => {},
    file: join(versions, running, 'fluxd.mjs'),
    running,
    elsewhere: { source, keys, limits },
  });
  return { box, fluxd, here };
};

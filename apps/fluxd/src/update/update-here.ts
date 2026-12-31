import { buildStamp } from '@flux/protocol';

import { releaseVersion } from '../release/release-version.ts';
import { installedProgram } from '../service/installed-program.ts';
import type { UpdateHere } from './box-updates.ts';
import type { FromElsewhere } from './find-release.ts';
import { findRelease } from './find-release.ts';
import { placeRelease } from './place-release.ts';
import { wentBack } from './went-back.ts';

export interface HereOptions extends Pick<UpdateHere, 'isService' | 'restart'> {
  readonly env: NodeJS.ProcessEnv;
  // The file that runs, and its version. Only a test gives them, and the rest.
  readonly file?: string;
  readonly running?: string;
  readonly elsewhere?: FromElsewhere;
  readonly place?: typeof placeRelease;
}

const notInstalled =
  'This fluxd is not installed as its installer does it, so it cannot put another version in its place. Install fluxd again.';

// Updates the installed fluxd that this file is a version of.
export const updateHere = ({
  env,
  isService,
  restart,
  file = import.meta.filename,
  running = buildStamp.version,
  elsewhere = {},
  place = placeRelease,
}: HereOptions): UpdateHere => ({
  isService,
  restart,
  wentBack: () => wentBack(file),
  find: (signal) => {
    const program = installedProgram(file);
    // A build from a checkout is told so by its version, and any other one here.
    if (program === undefined && releaseVersion.read(running) !== undefined) {
      return Promise.resolve({ ok: false, why: 'not_for_this_box', says: notInstalled });
    }
    const highest = releaseVersion.read(program?.inForce.highest ?? '');
    return findRelease({ ...elsewhere, running, highest, signal });
  },
  place: (release, signal) => {
    const program = installedProgram(file);
    if (program === undefined) {
      return Promise.resolve({ ok: false, why: 'not_usable', says: notInstalled });
    }
    return place({ ...elsewhere, program: program.folder, running, env, release, signal });
  },
});

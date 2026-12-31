import { lstatSync, renameSync } from 'node:fs';
import { join } from 'node:path';

import { syncFolder } from '../sync-folder.ts';
import { clearVersions } from './clear-versions.ts';
import { downloadRelease, type ToDownload } from './download-release.ts';
import { isPlaced } from './is-placed.ts';
import type { ProgramNow } from './look-at-program.ts';
import { type NotPlaced, notPlaced } from './not-placed.ts';

export interface ToFill extends Omit<ToDownload, 'into'> {
  readonly keys: readonly string[];
  // The version that runs here.
  readonly running: string;
}

const fill = async (order: ToFill, versions: string): Promise<NotPlaced | undefined> => {
  const { release, keys } = order;
  const { version } = release.manifest;
  const loaded = await downloadRelease({ ...order, into: versions });
  if (!loaded.ok) {
    if (loaded.why === 'not_stored') return notPlaced.notStored(loaded.code);
    return notPlaced[loaded.why === 'unreachable' ? 'unreachable' : 'notTrusted'](version);
  }
  // What counts is what the disk gives back. If it stops here, the next update clears the folder away.
  if (!isPlaced(loaded.folder, release, keys)) return notPlaced.notStored('EIO');
  renameSync(loaded.folder, join(versions, version));
  syncFolder(versions);
  return undefined;
};

// For who has the lock: sees to it that the folder of this version is there with all that was signed, and
// makes room for it first. One that is there already counts only if it is the same to the byte. Gives why
// it is not, or nothing.
export const fillVersion = async (
  order: ToFill,
  { versions, says }: ProgramNow,
): Promise<NotPlaced | undefined> => {
  const { version } = order.release.manifest;
  const folder = join(versions, version);
  const isThere = isPlaced(folder, order.release, order.keys);
  const needed = [says.current.version, says.before?.version ?? '', order.running];
  await clearVersions(versions, new Set(isThere ? [...needed, version] : needed));
  if (isThere) {
    // It may be there since an update that was killed before it did this.
    syncFolder(versions);
    return undefined;
  }
  if (lstatSync(folder, { throwIfNoEntry: false }) !== undefined) {
    return notPlaced.notUsable(
      `What is on this box as fluxd ${version} is not what was signed, or others can write in it, and it cannot be replaced now. Install fluxd again.`,
    );
  }
  return fill(order, versions);
};

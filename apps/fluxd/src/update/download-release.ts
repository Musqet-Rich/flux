import { closeSync, fsyncSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorCode } from '../error-code.ts';
import { isFileOf } from '../release/is-file-of.ts';
import { syncFolder } from '../sync-folder.ts';
import type { FoundRelease, FromElsewhere } from './find-release.ts';
import { loadBytes } from './load-bytes.ts';
import { releaseSource } from './release-source.ts';
import { updateLimits } from './update-limits.ts';

export interface ToDownload extends Omit<FromElsewhere, 'keys'> {
  // From `findRelease`.
  readonly release: FoundRelease;
  // The folder of this user's that has the versions, in which the new one is made.
  readonly into: string;
  readonly signal: AbortSignal;
}

// - `not_trusted`: a file is missing, or is not the one that was signed.
// - `unreachable`: it could not be loaded in time. Trying later may help.
// - `not_stored`: the disk would not have it. `code` is that of the system, such as ENOSPC.
export type Downloaded =
  | { readonly ok: true; readonly folder: string }
  | { readonly ok: false; readonly why: 'not_trusted' | 'unreachable' }
  | { readonly ok: false; readonly why: 'not_stored'; readonly code: string };

const write = (folder: string, name: string, bytes: Uint8Array): void => {
  // Never over one that is there.
  const file = openSync(join(folder, name), 'wx', 0o600);
  try {
    writeFileSync(file, bytes);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
};

// Why it stopped, or nothing once all files are there.
const fill = async (
  folder: string,
  { release, signal, source = releaseSource, ...more }: ToDownload,
): Promise<'not_trusted' | 'unreachable' | undefined> => {
  const limits = { ...updateLimits, ...more.limits };
  const until = AbortSignal.any([signal, AbortSignal.timeout(limits.load)]);
  const { manifest, signed } = release;
  for (const { name, size } of manifest.files) {
    const url = `${source.files}/v${manifest.version}/${name}`;
    // One at a time, so that no more than one is in memory.
    // oxlint-disable-next-line eslint/no-await-in-loop
    const loaded = await loadBytes({ url, max: size, within: limits.file, signal: until });
    if (!loaded.ok) return loaded.why === 'unreachable' ? 'unreachable' : 'not_trusted';
    if (!isFileOf(manifest, name, loaded.bytes)) return 'not_trusted';
    write(folder, name, loaded.bytes);
  }
  // Beside them, so that whoever puts the folder in its place can check it all once more.
  write(folder, 'manifest.json', signed.manifest);
  write(folder, 'manifest.json.sig', signed.signature);
  syncFolder(folder);
  return undefined;
};

// Loads the files of a release into a new folder, each held against what was signed before it is written.
// Gives the folder only when all are there and on the disk, and otherwise leaves none. After a kill a
// folder `.new-…` can be left, which nobody is ever given. It runs and changes nothing.
export const downloadRelease = async (order: ToDownload): Promise<Downloaded> => {
  let folder: string | undefined;
  let isWhole = false;
  try {
    folder = mkdtempSync(join(order.into, '.new-'));
    const why = await fill(folder, order);
    if (why !== undefined) return { ok: false, why };
    isWhole = true;
    return { ok: true, folder };
  } catch (error) {
    const code = errorCode(error);
    if (code === undefined) throw error;
    return { ok: false, why: 'not_stored', code };
  } finally {
    if (folder !== undefined && !isWhole) rmSync(folder, { recursive: true, force: true });
  }
};

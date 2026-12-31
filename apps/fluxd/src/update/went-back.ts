import { statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { installedProgram } from '../service/installed-program.ts';

export interface WentBack {
  // The version that was in force until then.
  readonly from: string;
  // When that was, by the clock of the disk.
  readonly since: number;
}

// Whether the operator took this box back to the version that this file is of, with `fluxd update --back`,
// and no update came after it. Only that writes the line, so no other start is ever taken for one.
export const wentBack = (file: string = import.meta.filename): WentBack | undefined => {
  const program = installedProgram(file);
  const { back, current } = program?.inForce ?? {};
  if (program === undefined || back === undefined) return undefined;
  if (current?.version !== basename(dirname(file))) return undefined;
  const { mtimeMs } = statSync(join(program.folder, 'in-force'));
  return { from: back, since: mtimeMs };
};

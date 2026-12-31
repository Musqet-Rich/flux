import { BuildError } from './build-error.ts';

// The files of a V2 release. V2 goes by these names, so a release of V3 that has none of them can
// never be taken for one of V2.
const ofV2 = new Set(['index.mjs', 'flux-mcp.mjs', 'flux-pi-extension.mjs']);

// Stops the build if one of these files, with or without its folder, is called like one of V2. Some
// disks do not tell capitals from small letters.
export const refuseV2Names = (files: readonly string[]): void => {
  const found = files.find((file) => ofV2.has((file.split(/[/\\]/u).at(-1) ?? '').toLowerCase()));
  if (found !== undefined) {
    throw new BuildError(`${found} has the name of a file of V2. Give it another one.`);
  }
};

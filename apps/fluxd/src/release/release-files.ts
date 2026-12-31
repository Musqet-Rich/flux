// The files of a release, by name (ADR 0069). `made` is what a release is made of today: all of
// them, each once. `needed` is what a box insists on in a later one, so that a release can gain a
// file and an older box still takes it.
const made: readonly string[] = ['fluxd.mjs', 'install.sh', 'licences.txt', 'starter.sh'];
const needed = 'fluxd.mjs';

// The names of V2's files. No file of ours is ever called that, so V2 finds none that it knows.
const ofV2 = new Set(['index.mjs', 'flux-mcp.mjs', 'flux-pi-extension.mjs']);

// A plain name, which cannot lead out of the folder it is put in: small letters, digits, dots and
// hyphens, at most 64, and no dot at either end.
const plain = /^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/u;

// What is published beside the files under these names (ADR 0069).
const beside = new Set(['manifest.json', 'manifest.json.sig']);

const isName = (name: string): boolean => plain.test(name) && !ofV2.has(name) && !beside.has(name);

export const releaseFiles: {
  made: typeof made;
  needed: typeof needed;
  isName: typeof isName;
} = { made, needed, isName };

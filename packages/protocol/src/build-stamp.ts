// Which build this is. All parts of a release carry the same one.
export interface BuildStamp {
  // That of a development build always ends in `-dev`, whatever it was made from. By version order
  // it comes before every candidate, so it is never taken for a newer one.
  version: string;
  // What it was made from, in full. Null in a development build: what is in it need not be in any
  // commit.
  commit: string | null;
}

// Put in by each build (`scripts/stamp-build.ts`).
declare const FLUX_BUILD: BuildStamp;

// Sources that run without a build have none, and to name what is not there would be an error.
export const buildStamp: BuildStamp =
  // oxlint-disable-next-line unicorn/no-typeof-undefined
  typeof FLUX_BUILD === 'undefined' ? { version: '0.0.0-dev', commit: null } : FLUX_BUILD;

import { buildOf } from './build-of.ts';

// What each build of fluxd, the relay and the app puts in the place of `FLUX_BUILD`, which
// `buildStamp` in the protocol package reads.
export const stampBuild = (...of: Parameters<typeof buildOf>): { FLUX_BUILD: string } => ({
  FLUX_BUILD: JSON.stringify(buildOf(...of)),
});

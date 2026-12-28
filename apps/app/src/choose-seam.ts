import type { Seam } from './connection/seam.ts';

// Set by `vite.config.ts`: true in development and in the demo, and in no release (ADR 0067).
declare const FLUX_PRETENDS: boolean;

// How this build reaches a box. A release has no way yet: the real one comes with slice S11. The
// build leaves out the branch that is not taken, and `e2e/app-build.test.ts` holds it to that.
export const chooseSeam = async (): Promise<Seam | undefined> => {
  if (FLUX_PRETENDS) {
    const { pretendFluxd } = await import('@flux/pretend-fluxd');
    return pretendFluxd({ delay: 40 });
  }
  return undefined;
};

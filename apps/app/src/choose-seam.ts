import type { Seam } from './connection/seam.ts';

// Set by `vite.config.ts`: true in development and in the demo, and in no release (ADR 0067).
declare const FLUX_PRETENDS: boolean;

// The pretend way to a box, in a build that has one. A release has none, and starts with its key
// (`start/app-start.ts`). The build leaves out the branch that is not taken, and
// `e2e/app-build.test.ts` holds it to that.
export const chooseSeam = async (): Promise<Seam | undefined> => {
  if (FLUX_PRETENDS) {
    const { pretendFluxd } = await import('@flux/pretend-fluxd');
    return pretendFluxd({ delay: 40 });
  }
  return undefined;
};

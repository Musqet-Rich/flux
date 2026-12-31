import type { InForce } from '../service/in-force.ts';
import { switchVersion } from '../update/switch-version.ts';

// Whether this version is not to come after what the box had. As with an update, the highest that it ever
// had counts, unless this is the one in force.
export const isTooOld = (version: string, { current, highest }: InForce): boolean =>
  version !== current?.version &&
  [current?.version, highest].some((one) => switchVersion.isBelow(version, one));

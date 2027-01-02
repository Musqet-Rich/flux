import type { SignedRelease } from '../update/signed-release.ts';
import type { Places } from './places-in.ts';

export interface ToPlaceProgram {
  readonly home: string;
  readonly places: Places;
  readonly release: SignedRelease;
  // The folder that it was loaded into and checked.
  readonly loaded: string;
  readonly keys: readonly string[];
  readonly serviceFile: string | undefined;
  // The line that goes on with what is there.
  readonly keepLine: string;
  // It comes into the place of a fluxd that an installer put there, whole or damaged.
  readonly isMend: boolean;
}

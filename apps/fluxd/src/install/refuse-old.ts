import type { InForce } from '../service/in-force.ts';
import { StartError } from '../start-error.ts';
import { isTooOld } from './is-too-old.ts';

export const refuseOld = (version: string, says: InForce): void => {
  if (!isTooOld(version, says)) return;
  const had = says.highest ?? says.current?.version ?? '';
  throw new StartError(
    `This installer has fluxd ${version}, and this box had ${had} already. Nothing was changed. Type the line of ${had} or of a later release.`,
  );
};

import type { ServiceManager, ServiceState } from '../service/service-manager.ts';
import { systemdPrograms } from '../service/systemd-programs.ts';
import { systemd } from '../service/systemd.ts';
import { unitThere } from './unit-there.ts';

interface Whose {
  readonly uid: number | undefined;
  readonly home: string;
  readonly starter: string | undefined;
}

// systemd for a removal, or nothing where none runs. It is asked also if the file of the service is gone, as it goes
// on with what it has loaded. Only if it does not answer then, as in a shell of `su`, there counts as none: a
// fluxd that never was a service can be removed there too, and so can one beside the service of another fluxd.
// `starter`: of the one to remove. Only a test gives the programs.
export const systemdToRemove = (
  { uid, home, starter }: Whose,
  programs = systemdPrograms(),
): ServiceManager | undefined => {
  // root can have no service (manager-here.ts).
  if (programs === undefined || uid === undefined || uid === 0) return undefined;
  const its = systemd(uid, programs);
  const state = (): ServiceState | undefined => {
    try {
      return its.state();
    } catch (error) {
      if (unitThere(home, starter) === 'maybe-own') throw error;
      return undefined;
    }
  };
  return { ...its, state };
};

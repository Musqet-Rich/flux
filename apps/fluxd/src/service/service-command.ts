import { StartError } from '../start-error.ts';
import type { AtService } from './at-service.ts';
import { endService } from './end-service.ts';
import { installService } from './install-service.ts';
import type { InstalledProgram } from './installed-program.ts';
import { ownService } from './own-service.ts';
import { refuseSession } from './refuse-session.ts';
import { serviceStatus } from './service-status.ts';

export type ServiceCommand = 'install' | 'status' | 'remove';

// Nothing if it is none. `run` and `node` are for the starter and not for a person.
const read = ([first, second, ...more]: readonly string[]): ServiceCommand | undefined => {
  if (first !== 'service' || more.length > 0) return undefined;
  return second === 'install' || second === 'status' || second === 'remove' ? second : undefined;
};

// Ends the service and takes its file away, and nothing else.
const remove = async (starter: string, at: AtService): Promise<void> => {
  const now = ownService(at, starter);
  const { settings, trouble } = now;
  if (trouble !== undefined) throw new StartError(`${trouble}\nNothing was changed.`);
  if (settings === undefined) {
    at.print('The service is not installed, so nothing was removed.\n');
    return;
  }
  await endService(now, at.launchd);
  at.print(
    'The service is removed, and its fluxd has ended. The data and the program are still there.\n',
  );
  const stays = at.launchd.stays?.();
  if (stays !== undefined) at.print(`${stays}\n`);
};

// Gives the exit code, and throws a StartError if it cannot be done. `program` is missing in a build
// from a checkout, which is no place for a service to run from.
const run = async (
  command: ServiceCommand,
  program: InstalledProgram | undefined,
  at: AtService,
): Promise<number> => {
  if (command === 'status') return serviceStatus(at, program?.starter);
  refuseSession(at.env);
  if (program === undefined) {
    throw new StartError('only an installed fluxd has a service, and this one is not installed.');
  }
  await (command === 'install' ? installService : remove)(program.starter, at);
  return 0;
};

export const serviceCommand: { read: typeof read; run: typeof run } = { read, run };
